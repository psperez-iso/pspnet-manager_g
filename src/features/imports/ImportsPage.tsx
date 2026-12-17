import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  ListChecks,
  Network,
  Pencil,
  Plus,
  Settings2,
  ShieldAlert,
  RefreshCw,
  Sun,
  Upload,
  Wind,
  X,
} from 'lucide-react';
import {
  DEFAULT_AVIFAUNA_TECHNOLOGISTS,
  DEFAULT_CHIROPTERA_TECHNOLOGISTS,
  DEVICE_ROLE_LABELS,
  INSTALLATION_TYPES,
  INSTALLATION_TYPE_LABELS,
  SELECTABLE_DEVICE_ROLES,
  VALIDATION_STATUSES,
  VALIDATION_STATUS_LABELS,
  WIND_TECHNOLOGISTS,
  type DeviceRole,
  type InstallationType,
  type ValidationStatus,
} from '../../domain/models/catalogs';
import type { CreateInstallationInput } from '../../domain/models/schemas';
import { SpainLocationAutocomplete } from '../../components/ui/SpainLocationAutocomplete';
import {
  computeNetworkFromIpAndPrefix,
  isValidIpv4,
  parsePrefixOrMask,
} from '../../domain/ipv4/ipv4Engine';
import { db } from '../../storage/db';
import { installationRepository } from '../../storage/repositories/installationRepository';
import { normalizeTurbineUniqueKey } from '../../storage/repositories/windFarmSyncHelper';
import {
  parseWorkbookBuffer,
  type ParsedWorkbookSheet,
} from './excelImportService';
import {
  applyInstallationsDiffPlan,
  applyNetworkSmartDiffPlan,
  applyTurbinesSmartDiffPlan,
  buildInstallationsDiffPlan,
  buildNetworkSmartDiffPlan,
  buildTurbinesSmartDiffPlan,
  detectTemplateKindFromSheet,
  downloadInstallationsTemplateExcel,
  downloadNetworkSmartTemplateExcel,
  downloadTurbinesSmartTemplateExcel,
  normalizeEthPortLabel,
  parseNumericTurbineToAeCode,
  refreshNetworkDiffPlanValidations,
  upgradeLegacyTemplateWorkbookAndLegend,
  type NetworkRowPayload,
  type DiffChangeEntry,
  type DuplicateResolutionMode,
  type InstallationTemplateKind,
  type SmartDiffPlan,
} from './smartTemplatesService';
import { TurbineChecklistPickerModal } from '../installations/TurbineChecklistPickerModal';
import { renderIconBySpec } from '../../components/ui/DeviceIconBadge';
import { FloatingTopNotice } from '../../components/ui/FloatingTopNotice';
import { ExternalDiagramConverterPanel } from './ExternalDiagramConverterPanel';
import { generateChallengeCode } from '../../utils/id';
import { normalizeForSearch } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

type ImportSectionMode =
  | 'network_template'
  | 'installations_template'
  | 'wind_turbines';

type TemplateDownloadTarget =
  | { family: 'network' }
  | { family: 'turbines' }
  | { family: 'installations'; kind: InstallationTemplateKind };

export const ImportsPage: React.FC = () => {
  const { readOnly } = useAppContext();

  const rawInstallations = useLiveQuery(
    () => installationRepository.listAll(),
    [],
    []
  );

  const allTurbines = useLiveQuery(() => db.windTurbines.toArray(), [], []);
  const allDevicesInDb = useLiveQuery(() => db.devices.toArray(), [], []);
  const allGroupsInDb = useLiveQuery(() => db.groups.toArray(), [], []);

  const installations = useMemo(
    () =>
      [...rawInstallations].sort((a, b) =>
        a.name.localeCompare(b.name, 'es', { numeric: true })
      ),
    [rawInstallations]
  );

  const windInstallations = useMemo(
    () => installations.filter((i) => i.type === 'wind'),
    [installations]
  );

  // Modal unificado de descarga para TODAS las plantillas (Vacía o Rellena eligiendo en desplegable)
  const [downloadModalTarget, setDownloadModalTarget] =
    useState<TemplateDownloadTarget | null>(null);
  const [downloadSourceSelection, setDownloadSourceSelection] =
    useState<string>('empty');
  const [downloadingExcel, setDownloadingExcel] = useState(false);

  // Configuración de carga
  const [importSection, setImportSection] =
    useState<ImportSectionMode>('network_template');
  const [instTemplateKind, setInstTemplateKind] =
    useState<InstallationTemplateKind>('wind');

  const [destinationMode, setDestinationMode] = useState<'existing' | 'new'>(
    'existing'
  );
  const [targetInstId, setTargetInstId] = useState<string>('');
  const [newInstName, setNewInstName] = useState('');
  const [newInstCode, setNewInstCode] = useState('');
  const [newInstType, setNewInstType] = useState<InstallationType>('wind');
  const [newInstStatus, setNewInstStatus] =
    useState<ValidationStatus>('in_preparation');
  const [newInstLocation, setNewInstLocation] = useState('');
  const [newInstNominalMw, setNewInstNominalMw] = useState('');
  const [newInstReleasedMw, setNewInstReleasedMw] = useState('');
  const [newInstIsHeaderSet, setNewInstIsHeaderSet] = useState(false);
  const [newInstEvacSetId, setNewInstEvacSetId] = useState('');
  const [newInstEvacSetName, setNewInstEvacSetName] = useState('');
  const [newInstTurbineCount, setNewInstTurbineCount] = useState('');
  const [newInstSelectedTechs, setNewInstSelectedTechs] = useState<string[]>([]);
  const [newInstCustomTechInput, setNewInstCustomTechInput] = useState('');
  const [newInstAviEnabled, setNewInstAviEnabled] = useState(false);
  const [newInstAviScope, setNewInstAviScope] = useState<
    'specific' | 'all_auto' | 'all_manual'
  >('specific');
  const [newInstAviAutoList, setNewInstAviAutoList] = useState('');
  const [newInstAviManualList, setNewInstAviManualList] = useState('');
  const [newInstAviAutoTech, setNewInstAviAutoTech] = useState('');
  const [newInstChiroEnabled, setNewInstChiroEnabled] = useState(false);
  const [newInstChiroScope, setNewInstChiroScope] = useState<
    'all' | 'specific'
  >('all');
  const [newInstChiroList, setNewInstChiroList] = useState('');
  const [newInstChiroTech, setNewInstChiroTech] = useState('');
  const [newInstFaunaPickerMode, setNewInstFaunaPickerMode] = useState<
    'avi_auto' | 'avi_manual' | 'chiro' | null
  >(null);
  const [newInstPvCts, setNewInstPvCts] = useState('');
  const [newInstPvInverters, setNewInstPvInverters] = useState('');
  const [newInstPvStringBoxes, setNewInstPvStringBoxes] = useState('');
  const [newInstPvTrackers, setNewInstPvTrackers] = useState('');
  const [newInstPvPanels, setNewInstPvPanels] = useState('');
  const [newInstNotes, setNewInstNotes] = useState('');
  const [showNewInstParamsPanel, setShowNewInstParamsPanel] = useState(true);

  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [sheets, setSheets] = useState<ParsedWorkbookSheet[]>([]);
  const [selectedSheetIdx, setSelectedSheetIdx] = useState<number>(0);

  // Ventana emergente de análisis previo, control de duplicados, reparto multi-tecnólogo y diferencias
  const [diffModalPlan, setDiffModalPlan] = useState<SmartDiffPlan | null>(
    null
  );
  const [applyDeletionsInDiff, setApplyDeletionsInDiff] = useState(false);
  const [deleteChallengeCode, setDeleteChallengeCode] = useState('');
  const [typedChallengeCode, setTypedChallengeCode] = useState('');

  const [renameDrafts, setRenameDrafts] = useState<Record<string, string>>({});
  const [manuallyEditingKeys, setManuallyEditingKeys] = useState<Set<string>>(
    new Set()
  );
  const [expandedNetEditKeys, setExpandedNetEditKeys] = useState<Set<string>>(
    new Set()
  );

  // Selector de aeros por tecnólogo dentro del análisis de Plantilla de Instalaciones Eólicas
  const [multiTechChecklistState, setMultiTechChecklistState] = useState<{
    entryKey: string;
    techName: string;
  } | null>(null);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const selectableTargetParks =
    importSection === 'wind_turbines' && windInstallations.length > 0
      ? windInstallations
      : installations;

  const effectiveDestinationMode =
    selectableTargetParks.length === 0 ? 'new' : destinationMode;
  const effectiveInstId = selectableTargetParks.some(
    (i) => i.id === targetInstId
  )
    ? targetInstId
    : '';
  const activeSheet: ParsedWorkbookSheet | undefined = sheets[selectedSheetIdx];

  const matchedExistingByNewName = useMemo(() => {
    const norm = normalizeForSearch(newInstName);
    if (!norm) return undefined;
    return installations.find((i) => normalizeForSearch(i.name) === norm);
  }, [installations, newInstName]);

  const matchedExistingByNewCode = useMemo(() => {
    const normCode = normalizeForSearch(newInstCode);
    if (!normCode) return undefined;
    return installations.find(
      (i) => i.code && normalizeForSearch(i.code) === normCode
    );
  }, [installations, newInstCode]);

  const substationInstallations = useMemo(
    () =>
      installations
        .filter((i) => i.type === 'substation')
        .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true })),
    [installations]
  );

  const sortedNewInstWindTechs = useMemo(() => {
    const extras = newInstSelectedTechs.filter(
      (t) => !WIND_TECHNOLOGISTS.includes(t as never)
    );
    return Array.from(new Set([...WIND_TECHNOLOGISTS, ...extras])).sort(
      (a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })
    );
  }, [newInstSelectedTechs]);

  const buildNewInstallationCreateInput = (): CreateInstallationInput => {
    const effType: InstallationType =
      importSection === 'wind_turbines' ? 'wind' : newInstType;
    const chosenSet = newInstEvacSetId
      ? substationInstallations.find((s) => s.id === newInstEvacSetId)
      : undefined;

    return {
      name: newInstName.trim(),
      code: newInstCode.trim() || undefined,
      type: effType,
      location: newInstLocation.trim(),
      status: newInstStatus,
      nominalPowerMw: newInstNominalMw.trim()
        ? Number(newInstNominalMw)
        : undefined,
      releasedPowerMw:
        effType !== 'substation' && newInstReleasedMw.trim()
          ? Number(newInstReleasedMw)
          : undefined,
      isHeaderSubstation:
        effType === 'substation' ? newInstIsHeaderSet : undefined,
      evacuationSubstationId:
        effType !== 'substation' ? newInstEvacSetId || undefined : undefined,
      evacuationSubstationName:
        effType !== 'substation'
          ? chosenSet?.name || newInstEvacSetName.trim() || undefined
          : undefined,
      turbineCount:
        effType === 'wind' && newInstTurbineCount.trim()
          ? Number(newInstTurbineCount)
          : undefined,
      turbineTechnologists:
        effType === 'wind' && newInstSelectedTechs.length > 0
          ? newInstSelectedTechs
          : undefined,
      avifaunaConfig:
        effType === 'wind'
          ? {
              enabled: newInstAviEnabled,
              allTurbinesAuto: newInstAviScope === 'all_auto',
              allTurbinesManual: newInstAviScope === 'all_manual',
              autoTurbinesList:
                newInstAviScope === 'specific' ? newInstAviAutoList : '',
              manualTurbinesList:
                newInstAviScope === 'specific' ? newInstAviManualList : '',
              autoTechnologist: newInstAviAutoTech || undefined,
            }
          : undefined,
      chiropteraConfig:
        effType === 'wind'
          ? {
              enabled: newInstChiroEnabled,
              allTurbinesAuto: newInstChiroScope === 'all',
              autoTurbinesList:
                newInstChiroScope === 'specific' ? newInstChiroList : '',
              technologist: newInstChiroTech || undefined,
            }
          : undefined,
      pvConfig:
        effType === 'pv'
          ? {
              ctCount: newInstPvCts.trim() ? Number(newInstPvCts) : undefined,
              invertersCount: newInstPvInverters.trim()
                ? Number(newInstPvInverters)
                : undefined,
              stringBoxesCount: newInstPvStringBoxes.trim()
                ? Number(newInstPvStringBoxes)
                : undefined,
              trackersCount: newInstPvTrackers.trim()
                ? Number(newInstPvTrackers)
                : undefined,
              solarPanelsCount: newInstPvPanels.trim()
                ? Number(newInstPvPanels)
                : undefined,
            }
          : undefined,
      notes: newInstNotes.trim(),
    };
  };

  const openDownloadTemplateModal = (target: TemplateDownloadTarget) => {
    setDownloadSourceSelection('empty');
    setDownloadModalTarget(target);
  };

  const handleConfirmTemplateDownload = async () => {
    if (!downloadModalTarget) return;
    setDownloadingExcel(true);
    try {
      if (downloadModalTarget.family === 'network') {
        await downloadNetworkSmartTemplateExcel(
          downloadSourceSelection === 'empty'
            ? undefined
            : downloadSourceSelection
        );
      } else if (downloadModalTarget.family === 'turbines') {
        await downloadTurbinesSmartTemplateExcel(
          downloadSourceSelection === 'empty'
            ? undefined
            : downloadSourceSelection
        );
      } else {
        await downloadInstallationsTemplateExcel(
          downloadModalTarget.kind,
          downloadSourceSelection
        );
      }
      setDownloadModalTarget(null);
    } finally {
      setDownloadingExcel(false);
    }
  };

  const handleUploadSpreadsheet = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setFeedback(null);
    try {
      const buf = await file.arrayBuffer();
      const parsedSheets = parseWorkbookBuffer(buf);
      if (parsedSheets.length === 0) {
        throw new Error(
          'El libro seleccionado no contiene filas de datos en su pestaña principal (recuerda rellenar la primera pestaña de datos, no sólo la de Leyenda).'
        );
      }

      const firstSheet = parsedSheets[0];
      const detected = detectTemplateKindFromSheet(
        firstSheet.sheetName,
        firstSheet.headers
      );

      if (detected.family === 'installations') {
        setImportSection('installations_template');
        setInstTemplateKind(detected.kind);
      } else if (detected.family === 'turbines') {
        setImportSection('wind_turbines');
      } else {
        setImportSection('network_template');
        const cleanFile = normalizeForSearch(
          file.name.replace(/\.(xlsx|xls|csv)$/i, '').replace(/_/g, ' ')
        );
        const foundInst = installations.find(
          (inst) =>
            cleanFile.includes(normalizeForSearch(inst.name)) &&
            normalizeForSearch(inst.name).length >= 3
        );
        if (!foundInst && !newInstName.trim()) {
          setNewInstName(
            file.name
              .replace(/\.(xlsx|xls|csv)$/i, '')
              .replace(/^Plantilla_(Red|Aerogeneradores)_/i, '')
              .replace(/_\d{4}-\d{2}-\d{2}.*$/, '')
              .replace(/_/g, ' ')
              .trim()
          );
        }
      }

      setLoadedFileName(file.name);
      setSheets(parsedSheets);
      setSelectedSheetIdx(0);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo leer el archivo Excel/CSV.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleUpgradeExistingExcelLegend = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setFeedback(null);
    try {
      const buf = await file.arrayBuffer();
      const outcome = await upgradeLegacyTemplateWorkbookAndLegend(
        buf,
        file.name
      );
      if (outcome.status === 'already_up_to_date') {
        setFeedback(
          `El archivo «${file.name}» (${outcome.templateLabel}) ya cuenta con la última versión de columnas y leyenda; no se ha aplicado ningún cambio.`
        );
      } else {
        setFeedback(
          `${outcome.templateLabel} actualizada a la versión vigente: descargado «${outcome.outFileName}» conservando tus datos y con la leyenda completa.`
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar la versión de la plantilla seleccionada.'
      );
    }
  };

  const handlePatchNetworkEntryPayload = (
    entryKey: string,
    updater: (cur: NetworkRowPayload) => NetworkRowPayload
  ) => {
    setDiffModalPlan((prev) => {
      if (!prev || prev.domain !== 'network') return prev;
      const existingDevNames = prev.targetInstallationId
        ? allDevicesInDb
            .filter(
              (d) =>
                d.installationId === prev.targetInstallationId &&
                d.role !== 'device_cluster'
            )
            .map((d) => d.name)
        : [];
      const existingCabNames = prev.targetInstallationId
        ? allGroupsInDb
            .filter((g) => g.installationId === prev.targetInstallationId)
            .map((g) => g.name)
        : [];

      const updatedPlan = {
        ...prev,
        entries: prev.entries.map((e) => {
          if (e.key !== entryKey) return e;
          const nextP = updater(e.payload as unknown as NetworkRowPayload);
          const errs: string[] = [];
          if (!nextP.name || !nextP.name.trim()) {
            errs.push('El nombre del dispositivo es obligatorio.');
          }
          if (nextP.ipCorp && !isValidIpv4(nextP.ipCorp.address)) {
            errs.push(`IP CORP inválida (${nextP.ipCorp.address}).`);
          }
          if (nextP.gwCorp && !isValidIpv4(nextP.gwCorp)) {
            errs.push(`Gateway inválido (${nextP.gwCorp}).`);
          }
          if (nextP.ipLocal && !isValidIpv4(nextP.ipLocal.address)) {
            errs.push(`IP Local inválida (${nextP.ipLocal.address}).`);
          }
          if (nextP.gwLocal && !isValidIpv4(nextP.gwLocal)) {
            errs.push(`GW Local inválido (${nextP.gwLocal}).`);
          }
          return {
            ...e,
            title: nextP.name || e.title,
            validationErrors: errs,
            payload: nextP as unknown as Record<string, unknown>,
          };
        }),
      };

      return refreshNetworkDiffPlanValidations(
        updatedPlan,
        existingDevNames,
        existingCabNames
      );
    });
  };

  const handleSetNetworkEntryUnifyHost = (
    entryKey: string,
    hostName: string
  ) => {
    handlePatchNetworkEntryPayload(entryKey, (cur) => ({
      ...cur,
      unifyHostName: hostName || undefined,
    }));
  };

  const handleAnalyzeAndReviewChanges = async () => {
    if (!activeSheet) return;
    setErrorMsg(null);

    try {
      if (importSection === 'installations_template') {
        const plan = await buildInstallationsDiffPlan(
          activeSheet.rows,
          instTemplateKind
        );
        if (plan.entries.length === 0 && plan.deleted.length === 0) {
          setFeedback('La plantilla no contiene filas de instalaciones para procesar.');
          return;
        }
        setApplyDeletionsInDiff(false);
        setDeleteChallengeCode(generateChallengeCode(5));
        setTypedChallengeCode('');
        setRenameDrafts({});
        setManuallyEditingKeys(new Set());
        setShowNewInstParamsPanel(true);
        setDiffModalPlan(plan);
        return;
      }

      if (effectiveDestinationMode === 'existing' && !effectiveInstId) {
        throw new Error(
          'Selecciona primero la instalación destino en el desplegable «2. Instalación destino *» (o pulsa «+ Crear nueva instalación»).'
        );
      }

      if (effectiveDestinationMode === 'new') {
        if (!newInstName.trim()) {
          throw new Error(
            'Indica el nombre de la nueva instalación que deseas crear para cargar la plantilla.'
          );
        }
        if (matchedExistingByNewName) {
          throw new Error(
            `Ya existe una instalación creada con el nombre «${matchedExistingByNewName.name}». Escribe un nombre nuevo que no exista o pulsa «Elegir instalación existente».`
          );
        }
        if (matchedExistingByNewCode) {
          throw new Error(
            `El Código / Siglas «${newInstCode.trim()}» ya está en uso por «${matchedExistingByNewCode.name}». Indica unas siglas libres.`
          );
        }
      }

      const resolvedExistingId =
        effectiveDestinationMode === 'existing' ? effectiveInstId : undefined;

      if (importSection === 'wind_turbines') {
        const plan = await buildTurbinesSmartDiffPlan({
          rows: activeSheet.rows,
          targetInstallationId: resolvedExistingId || undefined,
          newInstallationName: newInstName.trim(),
        });
        if (plan.entries.length === 0 && plan.deleted.length === 0) {
          setFeedback('La plantilla no contiene filas de aerogeneradores para procesar.');
          return;
        }
        setApplyDeletionsInDiff(false);
        setDeleteChallengeCode(generateChallengeCode(5));
        setTypedChallengeCode('');
        setRenameDrafts({});
        setManuallyEditingKeys(new Set());
        setShowNewInstParamsPanel(true);
        setDiffModalPlan(plan);
        return;
      }

      const plan = await buildNetworkSmartDiffPlan({
        rows: activeSheet.rows,
        targetInstallationId: resolvedExistingId || undefined,
        newInstallationName: newInstName.trim(),
      });

      if (plan.entries.length === 0 && plan.deleted.length === 0) {
        setFeedback(
          `Sin diferencias detectadas en «${plan.targetInstallationName}»: todos los equipos e IPs ya coinciden con la plantilla.`
        );
        return;
      }

      setApplyDeletionsInDiff(false);
      setDeleteChallengeCode(generateChallengeCode(5));
      setTypedChallengeCode('');
      setShowNewInstParamsPanel(true);
        setDiffModalPlan(plan);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo analizar la plantilla.'
      );
    }
  };

  const handleApplyRenameDraft = (entryKey: string) => {
    if (!diffModalPlan) return;
    const targetEntry = diffModalPlan.entries.find((e) => e.key === entryKey);
    if (!targetEntry) return;
    const rawDraft = (renameDrafts[entryKey] ?? targetEntry.title).trim();

    setDiffModalPlan((prev) => {
      if (!prev) return null;
      const updatedEntries = prev.entries.map((entry) => {
        if (entry.key !== entryKey) return entry;

        if (prev.domain === 'installations') {
          const normNext = normalizeForSearch(rawDraft);
          const matchedDb = normNext
            ? installations.find((i) => normalizeForSearch(i.name) === normNext)
            : undefined;
          const collidesDb = Boolean(matchedDb);
          const collidesOtherRow =
            Boolean(normNext) &&
            prev.entries.some(
              (other) =>
                other.key !== entryKey &&
                other.duplicateResolution !== 'skip_row' &&
                normalizeForSearch(String(other.payload.name ?? other.title)) ===
                  normNext
            );

          const baseErrors = entry.validationErrors.filter(
            (e) => !e.includes('Nombre*')
          );
          if (rawDraft.length < 2) {
            baseErrors.push(
              'Falta el campo obligatorio «Nombre*» (mínimo 2 caracteres).'
            );
          }

          const stillDup = collidesDb || collidesOtherRow;
          return {
            ...entry,
            title: rawDraft,
            action: 'add' as const,
            targetEntityId: matchedDb?.id,
            duplicateKind: collidesOtherRow
              ? ('duplicate_in_excel' as const)
              : collidesDb
                ? ('existing_in_db' as const)
                : undefined,
            duplicateResolution: stillDup
              ? ('block_until_resolved' as const)
              : undefined,
            detail: stillDup
              ? `«${rawDraft}» sigue coincidiendo con una instalación existente.`
              : `Nombre aplicado: «${rawDraft}» (se creará como nueva instalación válida).`,
            validationErrors: baseErrors,
            payload: {
              ...entry.payload,
              name: rawDraft,
            },
          };
        }

        if (prev.domain === 'turbines') {
          const parsedAe = parseNumericTurbineToAeCode(rawDraft, 99);
          const finalCode = parsedAe.canonicalCode || rawDraft;
          const uKey = normalizeTurbineUniqueKey(finalCode);
          const parkTbs = prev.targetInstallationId
            ? allTurbines.filter(
                (t) => t.installationId === prev.targetInstallationId
              )
            : [];
          const matchedDb = parkTbs.find(
            (t) => normalizeTurbineUniqueKey(t.turbineNumber) === uKey
          );
          const collidesOtherRow = prev.entries.some(
            (other) =>
              other.key !== entryKey &&
              other.duplicateResolution !== 'skip_row' &&
              normalizeTurbineUniqueKey(
                String(other.payload.turbineNumber ?? other.title)
              ) === uKey
          );

          const baseErrors = entry.validationErrors.filter(
            (e) => !e.includes('Nº Máquina*')
          );
          if (parsedAe.error) {
            baseErrors.push(parsedAe.error);
          }

          const stillDup = Boolean(matchedDb) || collidesOtherRow;
          return {
            ...entry,
            title: finalCode,
            action: 'add' as const,
            targetEntityId: matchedDb?.id,
            duplicateKind: collidesOtherRow
              ? ('duplicate_in_excel' as const)
              : matchedDb
                ? ('existing_in_db' as const)
                : undefined,
            duplicateResolution: stillDup
              ? ('block_until_resolved' as const)
              : undefined,
            detail: stillDup
              ? `«${finalCode}» sigue estando ocupado en el parque o repetido en el Excel.`
              : `Código aplicado: «${finalCode}» (a partir de «${rawDraft}»). Puedes volver a pulsar «Editar nombre» si deseas cambiarlo.`,
            validationErrors: baseErrors,
            payload: {
              ...entry.payload,
              rawExcelNumber: rawDraft,
              turbineNumber: finalCode,
            },
          };
        }

        return entry;
      });

      return { ...prev, entries: updatedEntries };
    });

    setManuallyEditingKeys((prevSet) => {
      const next = new Set(prevSet);
      next.delete(entryKey);
      return next;
    });
  };

  const openManualEditForEntry = (entry: DiffChangeEntry) => {
    setRenameDrafts((prev) => ({
      ...prev,
      [entry.key]: prev[entry.key] ?? entry.title,
    }));
    setManuallyEditingKeys((prev) => {
      const next = new Set(prev);
      next.add(entry.key);
      return next;
    });
  };

  const handleSetDuplicateResolution = (
    entryKey: string,
    resolution: DuplicateResolutionMode
  ) => {
    setDiffModalPlan((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        entries: prev.entries.map((e) =>
          e.key === entryKey ? { ...e, duplicateResolution: resolution } : e
        ),
      };
    });
  };

  const handleSetAllDbDuplicatesResolution = (
    resolution: 'update_existing' | 'skip_row'
  ) => {
    setDiffModalPlan((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        entries: prev.entries.map((e) =>
          e.duplicateKind === 'existing_in_db'
            ? { ...e, duplicateResolution: resolution }
            : e
        ),
      };
    });
  };

  // Actualizar asignación de aeros por tecnólogo en una fila de Plantilla de Instalaciones Eólicas
  const handleSaveMultiTechAssignmentInPlan = (
    entryKey: string,
    techName: string,
    selectedCodesStr: string
  ) => {
    setDiffModalPlan((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        entries: prev.entries.map((e) => {
          if (e.key !== entryKey) return e;
          const curMap =
            (e.payload.turbineTechAssignments as Record<string, string>) ?? {};
          return {
            ...e,
            payload: {
              ...e.payload,
              turbineTechAssignments: {
                ...curMap,
                [techName]: selectedCodesStr,
              },
            },
          };
        }),
      };
    });
  };

  const planSummaryStats = useMemo(() => {
    if (!diffModalPlan) {
      return {
        addCount: 0,
        modCount: 0,
        skipCount: 0,
        unresolvedDuplicates: 0,
        unresolvedErrors: 0,
        dbDuplicatesCount: 0,
      };
    }
    let addCount = 0;
    let modCount = 0;
    let skipCount = 0;
    let unresolvedDuplicates = 0;
    let unresolvedErrors = 0;
    let dbDuplicatesCount = 0;

    for (const e of diffModalPlan.entries) {
      if (e.duplicateKind === 'existing_in_db') dbDuplicatesCount += 1;
      if (e.duplicateResolution === 'skip_row') {
        skipCount += 1;
        continue;
      }
      if (e.duplicateResolution === 'block_until_resolved') {
        unresolvedDuplicates += 1;
      }
      if (e.validationErrors.length > 0) {
        unresolvedErrors += 1;
      }
      if (
        e.duplicateKind === 'existing_in_db' &&
        e.duplicateResolution === 'update_existing'
      ) {
        modCount += 1;
      } else if (!e.duplicateKind && e.action === 'modify') {
        modCount += 1;
      } else if (!e.duplicateKind && e.action === 'add') {
        addCount += 1;
      }
    }

    return {
      addCount,
      modCount,
      skipCount,
      unresolvedDuplicates,
      unresolvedErrors,
      dbDuplicatesCount,
    };
  }, [diffModalPlan]);

  const handleConfirmApplyDiffPlan = async () => {
    if (!diffModalPlan) return;
    if (
      planSummaryStats.unresolvedDuplicates > 0 ||
      planSummaryStats.unresolvedErrors > 0
    ) {
      return;
    }

    const mustVerifyDeleteCode =
      applyDeletionsInDiff && diffModalPlan.deleted.length > 0;
    if (
      mustVerifyDeleteCode &&
      typedChallengeCode.trim().toUpperCase() !== deleteChallengeCode
    ) {
      return;
    }

    setImporting(true);
    setErrorMsg(null);
    try {
      if (diffModalPlan.domain === 'installations') {
        const res = await applyInstallationsDiffPlan(
          diffModalPlan,
          applyDeletionsInDiff
        );
        setFeedback(
          `Plantilla de Instalaciones aplicada: +${res.created} creadas con todos sus elementos, ~${res.updated} actualizadas, -${res.deleted} eliminadas${res.skipped > 0 ? ` (${res.skipped} omitidas)` : ''}.`
        );
      } else if (diffModalPlan.domain === 'turbines') {
        if (!diffModalPlan.targetInstallationExists) {
          if (!newInstName.trim()) {
            throw new Error('El nombre de la nueva instalación es obligatorio.');
          }
          if (matchedExistingByNewName) {
            throw new Error(
              `Ya existe una instalación llamada «${matchedExistingByNewName.name}». Elige otro nombre antes de aplicar.`
            );
          }
          if (matchedExistingByNewCode) {
            throw new Error(
              `Las siglas «${newInstCode.trim()}» ya pertenecen a «${matchedExistingByNewCode.name}».`
            );
          }
        }
        const planWithLatestName = !diffModalPlan.targetInstallationExists
          ? { ...diffModalPlan, targetInstallationName: newInstName.trim() }
          : diffModalPlan;
        const res = await applyTurbinesSmartDiffPlan({
          plan: planWithLatestName,
          applyDeletions: applyDeletionsInDiff,
          newInstallationParams: !diffModalPlan.targetInstallationExists
            ? buildNewInstallationCreateInput()
            : undefined,
        });
        setTargetInstId(res.installationId);
        setDestinationMode('existing');
        setFeedback(
          `Plantilla de Aerogeneradores aplicada en «${planWithLatestName.targetInstallationName}»: +${res.added} nuevos, ~${res.modified} actualizados, -${res.deleted} eliminados${res.skipped > 0 ? ` (${res.skipped} omitidos)` : ''}.`
        );
      } else {
        if (!diffModalPlan.targetInstallationExists) {
          if (!newInstName.trim()) {
            throw new Error('El nombre de la nueva instalación es obligatorio.');
          }
          if (matchedExistingByNewName) {
            throw new Error(
              `Ya existe una instalación llamada «${matchedExistingByNewName.name}». Elige otro nombre antes de aplicar.`
            );
          }
          if (matchedExistingByNewCode) {
            throw new Error(
              `Las siglas «${newInstCode.trim()}» ya pertenecen a «${matchedExistingByNewCode.name}».`
            );
          }
        }
        const planWithLatestName = !diffModalPlan.targetInstallationExists
          ? { ...diffModalPlan, targetInstallationName: newInstName.trim() }
          : diffModalPlan;
        const res = await applyNetworkSmartDiffPlan({
          plan: planWithLatestName,
          applyDeletions: applyDeletionsInDiff,
          newInstallationType: newInstType,
          newInstallationParams: !diffModalPlan.targetInstallationExists
            ? buildNewInstallationCreateInput()
            : undefined,
        });
        setTargetInstId(res.installationId);
        setDestinationMode('existing');
        setFeedback(
          `Plantilla de Red sincronizada en «${planWithLatestName.targetInstallationName}»: +${res.added} añadidos, ~${res.modified} modificados, -${res.deleted} eliminados.`
        );
      }
      setDiffModalPlan(null);
      setSheets([]);
      setLoadedFileName(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al aplicar los cambios.'
      );
    } finally {
      setImporting(false);
    }
  };

  // Datos activos si el usuario abrió el selector de aeros por tecnólogo en el análisis
  const activeMultiTechEntry: DiffChangeEntry | undefined =
    multiTechChecklistState && diffModalPlan
      ? diffModalPlan.entries.find(
          (e) => e.key === multiTechChecklistState.entryKey
        )
      : undefined;

  const downloadDropdownInstallations = useMemo(() => {
    if (!downloadModalTarget) return [];
    if (downloadModalTarget.family === 'turbines') return windInstallations;
    if (downloadModalTarget.family === 'installations') {
      return installations.filter((i) => i.type === downloadModalTarget.kind);
    }
    return installations;
  }, [downloadModalTarget, installations, windInstallations]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Plantillas Inteligentes
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Todas las plantillas permiten descargarse vacías o rellenas con los datos actuales de la app, e incluyen control previo anti-duplicados, validación de campos y sincronización diferencial.
          </p>
        </div>

        {/* 5 Tarjetas de descarga: TODAS abren el selector para elegir Vacía o Rellena */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <button
            type="button"
            onClick={() => openDownloadTemplateModal({ family: 'network' })}
            className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 transition hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-200"
          >
            <Network className="h-4 w-4 shrink-0 text-emerald-500" />
            <div>
              <span className="block">Plantilla de Red</span>
              <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                Vacía o rellena por parque
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              openDownloadTemplateModal({
                family: 'installations',
                kind: 'wind',
              })
            }
            className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 transition hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-200"
          >
            <Wind className="h-4 w-4 shrink-0 text-emerald-500" />
            <div>
              <span className="block">Instalaciones Eólica</span>
              <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                Vacía o rellena (MW, Aeros…)
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              openDownloadTemplateModal({
                family: 'installations',
                kind: 'pv',
              })
            }
            className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 transition hover:border-amber-500 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-200"
          >
            <Sun className="h-4 w-4 shrink-0 text-amber-500" />
            <div>
              <span className="block">Instalaciones Solar FV</span>
              <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                Vacía o rellena (CTs, Trackers)
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              openDownloadTemplateModal({
                family: 'installations',
                kind: 'substation',
              })
            }
            className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 transition hover:border-purple-500 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-200"
          >
            <span className="shrink-0 text-purple-500">
              {renderIconBySpec('substation_set', 'h-4 w-4')}
            </span>
            <div>
              <span className="block">Instalaciones SET</span>
              <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                Vacía o rellena (Cabecera SI/NO)
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => openDownloadTemplateModal({ family: 'turbines' })}
            className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 transition hover:border-sky-500 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-200"
          >
            <Download className="h-4 w-4 shrink-0 text-sky-500" />
            <div>
              <span className="block">Plantilla Aeros</span>
              <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                Vacía o rellena por parque
              </span>
            </div>
          </button>
        </div>
      </div>

      <FloatingTopNotice
        message={errorMsg ?? feedback}
        variant={errorMsg ? 'error' : 'success'}
        durationMs={errorMsg ? 15000 : 8500}
        onClose={() => {
          if (errorMsg) setErrorMsg(null);
          else setFeedback(null);
        }}
      />

      {/* RECUADRO 1: CARGA DE PLANTILLAS INTELIGENTES OFICIALES (CON ICONO, TÍTULO Y SUBTÍTULO) */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3.5 dark:border-[#223042]">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
              <FileSpreadsheet className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Cargar Plantilla Inteligente Oficial en la App
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                Sube una Plantilla Oficial de Red, Instalaciones o Aerogeneradores (.xlsx / .csv) para validar campos obligatorios, controlar duplicados y aplicar cambios diferenciales.
              </p>
            </div>
          </div>

          <div className="group relative inline-flex">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sky-500/45 bg-sky-500/10 px-3.5 py-1.5 text-xs font-bold text-sky-900 transition hover:bg-sky-500/20 dark:text-sky-200">
              <RefreshCw className="h-3.5 w-3.5 text-sky-500" />
              <span>Actualizar versión de Plantillas</span>
              <input
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => void handleUpgradeExistingExcelLegend(e)}
                className="hidden"
              />
            </label>

            {/* Mensaje emergente instantáneo visible mientras el ratón permanece encima del botón */}
            <div
              role="tooltip"
              className="pointer-events-none invisible absolute top-full right-0 z-40 mt-2 w-80 rounded-xl border border-sky-500/40 bg-slate-900 p-3 text-[11px] leading-relaxed font-normal text-slate-100 opacity-0 shadow-2xl transition-all duration-150 group-hover:visible group-hover:opacity-100 dark:border-sky-400/40 dark:bg-[#1a2636]"
            >
              <strong className="mb-1 block font-bold text-sky-300">
                ¿Para qué sirve «Actualizar versión de Plantillas»?
              </strong>
              Sube cualquiera de las 5 Plantillas Oficiales (Red, Eólica, Solar FV, SET o Aeros) de versiones anteriores para adaptar sus columnas (ej. SET Asociada, Bocas ETH o NAT), reparar máscaras sin puntos y regenerar su leyenda completa conservando tus datos. Si el Excel ya está actualizado, te avisará sin aplicar cambios.
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 text-xs md:grid-cols-3">
          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300">
              1. Tipo de plantilla a cargar *
            </label>
            <select
              value={importSection}
              onChange={(e) =>
                setImportSection(e.target.value as ImportSectionMode)
              }
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
            >
              <option value="network_template">
                Plantilla de Red (Dispositivos, Armarios, IP CORP y Local)
              </option>
              <option value="installations_template">
                Plantilla de Instalaciones (Eólica, Fotovoltaica o SET)
              </option>
              <option value="wind_turbines">
                Plantilla de Aerogeneradores (PLC, SW, Alarmas, Fauna)
              </option>
            </select>
          </div>

          {importSection === 'installations_template' ? (
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300">
                2. Tipología de las instalaciones del Excel *
              </label>
              <select
                value={instTemplateKind}
                onChange={(e) =>
                  setInstTemplateKind(
                    e.target.value as InstallationTemplateKind
                  )
                }
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="wind">Planta Eólica (autodetectado)</option>
                <option value="pv">Planta Fotovoltaica / Solar</option>
                <option value="substation">Subestación Eléctrica (SET)</option>
              </select>
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between">
                <label className="block font-bold text-slate-700 dark:text-slate-300">
                  2. Instalación destino *
                </label>
                {selectableTargetParks.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setDestinationMode((m) =>
                        m === 'existing' ? 'new' : 'existing'
                      )
                    }
                    className="text-[11px] font-bold text-emerald-600 hover:underline dark:text-emerald-400"
                  >
                    {effectiveDestinationMode === 'existing'
                      ? '+ Crear nueva instalación'
                      : 'Elegir instalación existente'}
                  </button>
                )}
              </div>

              {effectiveDestinationMode === 'existing' ? (
                <select
                  value={effectiveInstId}
                  onChange={(e) => setTargetInstId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="">— Selecciona una instalación destino —</option>
                  {selectableTargetParks.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="mt-1.5 space-y-1.5">
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      type="text"
                      value={newInstName}
                      onChange={(e) => setNewInstName(e.target.value)}
                      placeholder="Nombre instalación…"
                      className="col-span-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                    />
                    <select
                      value={
                        importSection === 'wind_turbines' ? 'wind' : newInstType
                      }
                      disabled={importSection === 'wind_turbines'}
                      onChange={(e) =>
                        setNewInstType(e.target.value as InstallationType)
                      }
                      className="rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-[11px] dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                    >
                      {[...INSTALLATION_TYPES]
                        .sort((a, b) =>
                          INSTALLATION_TYPE_LABELS[a].localeCompare(
                            INSTALLATION_TYPE_LABELS[b],
                            'es'
                          )
                        )
                        .map((t) => (
                          <option key={t} value={t}>
                            {INSTALLATION_TYPE_LABELS[t]}
                          </option>
                        ))}
                    </select>
                  </div>
                  {matchedExistingByNewName && (
                    <p className="rounded-lg border border-red-500/50 bg-red-500/10 px-2.5 py-1.5 text-[10.5px] font-bold text-red-700 dark:text-red-300">
                      ⛔ La instalación «{matchedExistingByNewName.name}» ya está creada. Escribe un nombre distinto o pulsa «Elegir instalación existente».
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300">
              3. Cargar archivo Excel (.xlsx / .csv) *
            </label>
            <label className="mt-1.5 flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-sm hover:bg-emerald-400">
              <Upload className="h-4 w-4" />
              <span className="truncate">
                {loadedFileName ?? 'Seleccionar archivo Excel…'}
              </span>
              <input
                type="file"
                disabled={readOnly}
                accept=".xlsx,.xls,.csv"
                onChange={(e) => void handleUploadSpreadsheet(e)}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </section>

      {/* PANEL DE HOJA CARGADA */}
      {activeSheet && (
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-[#223042]">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <FileSpreadsheet className="h-5 w-5 text-emerald-500" />
              <span className="font-bold text-slate-900 dark:text-white">
                {loadedFileName}
              </span>
              <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-800 dark:text-emerald-300">
                {activeSheet.rows.length} fila(s) detectadas en «{activeSheet.sheetName}»
              </span>
            </div>
          </div>

          <div className="max-h-64 overflow-auto rounded-xl border border-slate-200 dark:border-[#223042]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 text-[11px] text-slate-600 uppercase dark:bg-[#182230] dark:text-slate-400">
                <tr>
                  {activeSheet.headers.slice(0, 11).map((h) => (
                    <th key={h} className="px-3 py-2 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {activeSheet.rows.slice(0, 50).map((row, rIdx) => (
                  <tr key={rIdx}>
                    {activeSheet.headers.slice(0, 11).map((h) => (
                      <td
                        key={h}
                        className="px-3 py-1.5 whitespace-nowrap text-slate-700 dark:text-slate-300"
                      >
                        {row[h] || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-[#223042]">
            <button
              type="button"
              onClick={() => {
                setSheets([]);
                setLoadedFileName(null);
              }}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={readOnly || importing}
              onClick={() => void handleAnalyzeAndReviewChanges()}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Network className="h-4 w-4" />
              <span>Analizar Excel (validar campos y duplicados)…</span>
            </button>
          </div>
        </section>
      )}

      {/* RECUADRO 2 (DEBAJO): IMPORTAR O CONVERTIR DESDE ESQUEMA / DOCUMENTO EXTERNO (VISIO, PDF, EXCEL LIBRE O IMAGEN) */}
      <ExternalDiagramConverterPanel
        installations={installations}
        readOnly={readOnly}
        onFeedback={(msg) => {
          setErrorMsg(null);
          setFeedback(msg);
        }}
        onError={(err) => setErrorMsg(err)}
      />

      {/* VENTANA EMERGENTE UNIFICADA DE DESCARGA (VACÍA O RELLENA DE DESPLEGABLE) */}
      {downloadModalTarget && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-[#223042]">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {downloadModalTarget.family === 'network'
                  ? 'Descargar Plantilla de Red (.xlsx)'
                  : downloadModalTarget.family === 'turbines'
                    ? 'Descargar Plantilla de Aerogeneradores (.xlsx)'
                    : downloadModalTarget.kind === 'wind'
                      ? 'Descargar Plantilla Instalaciones Eólicas (.xlsx)'
                      : downloadModalTarget.kind === 'pv'
                        ? 'Descargar Plantilla Instalaciones Solar FV (.xlsx)'
                        : 'Descargar Plantilla Instalaciones SET (.xlsx)'}
              </h3>
              <button
                type="button"
                onClick={() => setDownloadModalTarget(null)}
                className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <p className="text-slate-600 dark:text-slate-300">
                Selecciona si deseas descargar la plantilla <strong>vacía</strong> o <strong>rellena</strong> con los datos actuales registrados en la aplicación:
              </p>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300">
                  Contenido de la plantilla
                </label>
                <select
                  value={downloadSourceSelection}
                  onChange={(e) => setDownloadSourceSelection(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="empty">— Plantilla vacía —</option>
                  {downloadModalTarget.family === 'installations' &&
                    downloadDropdownInstallations.length > 0 && (
                      <option value="all">
                        ★ Todas las instalaciones registradas de este tipo (
                        {downloadDropdownInstallations.length})
                      </option>
                    )}
                  {downloadDropdownInstallations.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      Rellena: {inst.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-[#223042]">
              <button
                type="button"
                onClick={() => setDownloadModalTarget(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={downloadingExcel}
                onClick={() => void handleConfirmTemplateDownload()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  {downloadingExcel ? 'Generando Excel…' : 'Descargar .xlsx'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VENTANA EMERGENTE AMPLIA DE ANÁLISIS PREVIO, PARÁMETROS DE NUEVA INSTALACIÓN, ANTI-DUPLICADOS Y DIFERENCIAS */}
      {diffModalPlan && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/80 p-2 backdrop-blur-sm md:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[94vh] w-full max-w-[96vw] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl md:p-6 xl:max-w-[1620px] dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3.5 dark:border-[#223042]">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 md:text-lg dark:text-white">
                  Análisis Previo de Validación, Duplicados y Cambios del Excel
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Destino:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {!diffModalPlan.targetInstallationExists &&
                    diffModalPlan.domain !== 'installations'
                      ? `${newInstName.trim() || diffModalPlan.targetInstallationName} (Nueva instalación a crear)`
                      : diffModalPlan.targetInstallationName}
                  </strong>
                </p>
              </div>

              <div className="flex items-center gap-2">
                {!diffModalPlan.targetInstallationExists &&
                  diffModalPlan.domain !== 'installations' && (
                    <button
                      type="button"
                      onClick={() => setShowNewInstParamsPanel((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/45 bg-sky-500/10 px-3.5 py-1.5 text-xs font-bold text-sky-900 transition hover:bg-sky-500/20 dark:text-sky-200"
                    >
                      <Settings2 className="h-3.5 w-3.5 text-sky-500" />
                      <span>
                        {showNewInstParamsPanel
                          ? 'Ocultar parámetros de nueva instalación'
                          : 'Parámetros de creación de nueva instalación'}
                      </span>
                      {showNewInstParamsPanel ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => setDiffModalPlan(null)}
                  className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="mt-4 flex-1 space-y-4 overflow-y-auto pr-1 text-xs">
              {/* BLOQUE DESPLEGABLE DE PARÁMETROS COMPLETOS DE NUEVA INSTALACIÓN (IDÉNTICO A LA SECCIÓN INSTALACIONES) */}
              {!diffModalPlan.targetInstallationExists &&
                diffModalPlan.domain !== 'installations' && (
                  <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-[#223042] dark:bg-[#151f2c]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Settings2 className="h-4 w-4 text-emerald-500" />
                        <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                          Nueva instalación a crear:{' '}
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {newInstName.trim() || '(Sin nombre)'}
                          </span>{' '}
                          ·{' '}
                          {
                            INSTALLATION_TYPE_LABELS[
                              importSection === 'wind_turbines'
                                ? 'wind'
                                : newInstType
                            ]
                          }
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowNewInstParamsPanel((v) => !v)}
                        className="text-xs font-bold text-sky-600 hover:underline dark:text-sky-400"
                      >
                        {showNewInstParamsPanel
                          ? 'Contraer parámetros ▲'
                          : 'Editar todos los parámetros de la instalación ▼'}
                      </button>
                    </div>

                    {(matchedExistingByNewName ||
                      matchedExistingByNewCode ||
                      !newInstName.trim()) && (
                      <div className="rounded-xl border border-red-500/55 bg-red-500/15 px-3 py-2 text-xs font-bold text-red-800 dark:text-red-200">
                        {!newInstName.trim() && (
                          <div>
                            ⛔ El nombre de la nueva instalación es obligatorio.
                          </div>
                        )}
                        {matchedExistingByNewName && (
                          <div>
                            ⛔ Ya existe una instalación con el nombre «
                            {matchedExistingByNewName.name}». Indica un nombre
                            libre para poder crearla.
                          </div>
                        )}
                        {matchedExistingByNewCode && (
                          <div>
                            ⛔ El Código / Siglas «{newInstCode.trim()}» ya está
                            en uso por «{matchedExistingByNewCode.name}».
                          </div>
                        )}
                      </div>
                    )}

                    {showNewInstParamsPanel && (
                      <div className="space-y-3.5 border-t border-slate-200 pt-3.5 dark:border-[#223042]">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                          <div className="sm:col-span-2 lg:col-span-2">
                            <label className="block font-semibold text-slate-700 dark:text-slate-300">
                              Nombre de la instalación / parque *
                            </label>
                            <input
                              type="text"
                              value={newInstName}
                              onChange={(e) => setNewInstName(e.target.value)}
                              placeholder="Ej. PE Saso Plano / PFV Aljarafe"
                              className={`mt-1 w-full rounded-xl border px-3 py-1.5 text-xs font-bold ${
                                matchedExistingByNewName || !newInstName.trim()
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
                              value={newInstCode}
                              onChange={(e) =>
                                setNewInstCode(e.target.value.toUpperCase())
                              }
                              placeholder="Ej. ESP / ALJ"
                              className={`mt-1 w-full rounded-xl border px-3 py-1.5 font-mono text-xs font-bold ${
                                matchedExistingByNewCode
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
                              disabled={importSection === 'wind_turbines'}
                              value={
                                importSection === 'wind_turbines'
                                  ? 'wind'
                                  : newInstType
                              }
                              onChange={(e) =>
                                setNewInstType(
                                  e.target.value as InstallationType
                                )
                              }
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                            >
                              {[...INSTALLATION_TYPES]
                                .sort((a, b) =>
                                  INSTALLATION_TYPE_LABELS[a].localeCompare(
                                    INSTALLATION_TYPE_LABELS[b],
                                    'es'
                                  )
                                )
                                .map((t) => (
                                  <option key={t} value={t}>
                                    {INSTALLATION_TYPE_LABELS[t]}
                                  </option>
                                ))}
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
                              value={newInstNominalMw}
                              onChange={(e) =>
                                setNewInstNominalMw(e.target.value)
                              }
                              placeholder="Ej. 50"
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                            />
                          </div>

                          {(importSection === 'wind_turbines'
                            ? 'wind'
                            : newInstType) !== 'substation' ? (
                            <div>
                              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                                Potencia Liberada (MW)
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={newInstReleasedMw}
                                onChange={(e) =>
                                  setNewInstReleasedMw(e.target.value)
                                }
                                placeholder="Ej. 48.5"
                                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                              />
                            </div>
                          ) : (
                            <div>
                              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                                ¿SET de Cabecera?
                              </label>
                              <select
                                value={newInstIsHeaderSet ? 'SI' : 'NO'}
                                onChange={(e) =>
                                  setNewInstIsHeaderSet(e.target.value === 'SI')
                                }
                                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                              >
                                <option value="NO">NO (SET Planta)</option>
                                <option value="SI">SÍ (SET Cabecera)</option>
                              </select>
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <div className="lg:col-span-2">
                            <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                              Ubicación / Provincia (autocompletado España)
                            </label>
                            <SpainLocationAutocomplete
                              value={newInstLocation}
                              onChange={setNewInstLocation}
                              placeholder="Escribe municipio o provincia…"
                            />
                          </div>

                          <div>
                            <label className="block font-semibold text-slate-700 dark:text-slate-300">
                              Estado
                            </label>
                            <select
                              value={newInstStatus}
                              onChange={(e) =>
                                setNewInstStatus(
                                  e.target.value as ValidationStatus
                                )
                              }
                              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                            >
                              {VALIDATION_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {VALIDATION_STATUS_LABELS[st]}
                                </option>
                              ))}
                            </select>
                          </div>

                          {(importSection === 'wind_turbines'
                            ? 'wind'
                            : newInstType) !== 'substation' && (
                            <div>
                              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                                SET asociada donde evacúa
                              </label>
                              <div className="mt-1 flex gap-1.5">
                                <select
                                  value={newInstEvacSetId}
                                  onChange={(e) =>
                                    setNewInstEvacSetId(e.target.value)
                                  }
                                  className="w-1/2 rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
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
                                  disabled={Boolean(newInstEvacSetId)}
                                  value={newInstEvacSetName}
                                  onChange={(e) =>
                                    setNewInstEvacSetName(e.target.value)
                                  }
                                  placeholder="O nombre SET…"
                                  className="w-1/2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:opacity-50 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                />
                              </div>
                            </div>
                          )}
                        </div>

                        {(importSection === 'wind_turbines'
                          ? 'wind'
                          : newInstType) === 'wind' && (
                          <div className="space-y-3 rounded-xl border border-slate-200 bg-white/80 p-3.5 dark:border-[#223042] dark:bg-[#182230]">
                            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                              <div>
                                <label className="block font-bold text-slate-800 dark:text-slate-200">
                                  Número de aerogeneradores
                                </label>
                                <select
                                  value={newInstTurbineCount}
                                  onChange={(e) =>
                                    setNewInstTurbineCount(e.target.value)
                                  }
                                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                                >
                                  <option value="">—</option>
                                  {Array.from({ length: 120 }, (_, i) => i + 1).map(
                                    (n) => (
                                      <option key={n} value={String(n)}>
                                        {n}
                                      </option>
                                    )
                                  )}
                                </select>
                              </div>

                              <div className="lg:col-span-2">
                                <label className="block font-bold text-slate-800 dark:text-slate-200">
                                  Tecnólogos de máquinas del parque (A–Z, múltiples)
                                </label>
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                  {sortedNewInstWindTechs.map((tech) => {
                                    const active =
                                      newInstSelectedTechs.includes(tech);
                                    return (
                                      <button
                                        key={tech}
                                        type="button"
                                        onClick={() =>
                                          setNewInstSelectedTechs((prev) =>
                                            prev.includes(tech)
                                              ? prev.filter((x) => x !== tech)
                                              : [...prev, tech]
                                          )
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
                                    value={newInstCustomTechInput}
                                    onChange={(e) =>
                                      setNewInstCustomTechInput(e.target.value)
                                    }
                                    placeholder="Escribir otro tecnólogo manual…"
                                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1 text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const c = newInstCustomTechInput.trim();
                                      if (!c) return;
                                      setNewInstSelectedTechs((prev) =>
                                        prev.includes(c) ? prev : [...prev, c]
                                      );
                                      setNewInstCustomTechInput('');
                                    }}
                                    className="rounded-xl border border-slate-300 bg-white px-3 py-1 text-xs font-bold text-slate-700 hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-200"
                                  >
                                    Añadir
                                  </button>
                                </div>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#223042] dark:bg-[#121a24]">
                                <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-slate-900 dark:text-white">
                                  <input
                                    type="checkbox"
                                    checked={newInstAviEnabled}
                                    onChange={(e) =>
                                      setNewInstAviEnabled(e.target.checked)
                                    }
                                    className="h-4 w-4 rounded text-sky-500"
                                  />
                                  <span className="text-sky-500">
                                    {renderIconBySpec('bird_avifauna', 'h-4 w-4')}
                                  </span>
                                  <span>Avifauna</span>
                                </label>

                                {newInstAviEnabled && (
                                  <div className="space-y-2 pt-1">
                                    <div className="flex flex-wrap gap-3 text-[11px] font-semibold">
                                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                                        <input
                                          type="radio"
                                          checked={
                                            newInstAviScope === 'specific'
                                          }
                                          onChange={() =>
                                            setNewInstAviScope('specific')
                                          }
                                        />
                                        <span>Aeros específicos</span>
                                      </label>
                                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                                        <input
                                          type="radio"
                                          checked={
                                            newInstAviScope === 'all_auto'
                                          }
                                          onChange={() =>
                                            setNewInstAviScope('all_auto')
                                          }
                                        />
                                        <span>Todos Automático</span>
                                      </label>
                                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                                        <input
                                          type="radio"
                                          checked={
                                            newInstAviScope === 'all_manual'
                                          }
                                          onChange={() =>
                                            setNewInstAviScope('all_manual')
                                          }
                                        />
                                        <span>Todos Manual</span>
                                      </label>
                                    </div>

                                    {newInstAviScope === 'specific' && (
                                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/5 p-2">
                                          <div className="flex items-center justify-between gap-1">
                                            <span className="text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
                                              AUTOMÁTICA
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setNewInstFaunaPickerMode(
                                                  'avi_auto'
                                                )
                                              }
                                              className="rounded bg-emerald-500 px-2 py-0.5 text-[10px] font-bold text-slate-950"
                                            >
                                              Elegir aeros…
                                            </button>
                                          </div>
                                          <p className="mt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                            {newInstAviAutoList || 'Ninguno'}
                                          </p>
                                        </div>
                                        <div className="rounded-lg border border-amber-500/35 bg-amber-500/5 p-2">
                                          <div className="flex items-center justify-between gap-1">
                                            <span className="text-[10.5px] font-bold text-amber-700 dark:text-amber-300">
                                              MANUAL
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setNewInstFaunaPickerMode(
                                                  'avi_manual'
                                                )
                                              }
                                              className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-950"
                                            >
                                              Elegir aeros…
                                            </button>
                                          </div>
                                          <p className="mt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                            {newInstAviManualList || 'Ninguno'}
                                          </p>
                                        </div>
                                      </div>
                                    )}

                                    <select
                                      value={newInstAviAutoTech}
                                      onChange={(e) =>
                                        setNewInstAviAutoTech(e.target.value)
                                      }
                                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                    >
                                      <option value="">
                                        — Tecnólogo Avifauna Automática —
                                      </option>
                                      {[...DEFAULT_AVIFAUNA_TECHNOLOGISTS]
                                        .sort((a, b) => a.localeCompare(b, 'es'))
                                        .map((t) => (
                                          <option key={t} value={t}>
                                            {t}
                                          </option>
                                        ))}
                                    </select>
                                  </div>
                                )}
                              </div>

                              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#223042] dark:bg-[#121a24]">
                                <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-slate-900 dark:text-white">
                                  <input
                                    type="checkbox"
                                    checked={newInstChiroEnabled}
                                    onChange={(e) =>
                                      setNewInstChiroEnabled(e.target.checked)
                                    }
                                    className="h-4 w-4 rounded text-purple-500"
                                  />
                                  <span className="text-purple-400">
                                    {renderIconBySpec(
                                      'bat_chiroptera',
                                      'h-4 w-4'
                                    )}
                                  </span>
                                  <span>Quirópteros</span>
                                </label>

                                {newInstChiroEnabled && (
                                  <div className="space-y-2 pt-1">
                                    <div className="flex flex-wrap gap-3 text-[11px] font-semibold">
                                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                                        <input
                                          type="radio"
                                          checked={newInstChiroScope === 'all'}
                                          onChange={() =>
                                            setNewInstChiroScope('all')
                                          }
                                        />
                                        <span>Todos los aeros</span>
                                      </label>
                                      <label className="inline-flex cursor-pointer items-center gap-1.5">
                                        <input
                                          type="radio"
                                          checked={
                                            newInstChiroScope === 'specific'
                                          }
                                          onChange={() =>
                                            setNewInstChiroScope('specific')
                                          }
                                        />
                                        <span>Aeros específicos</span>
                                      </label>
                                    </div>

                                    {newInstChiroScope === 'specific' && (
                                      <div className="flex items-center justify-between rounded-lg border border-purple-500/35 bg-purple-500/5 p-2">
                                        <span className="font-mono text-[10px]">
                                          {newInstChiroList || 'Ninguno'}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setNewInstFaunaPickerMode('chiro')
                                          }
                                          className="rounded bg-purple-500 px-2 py-0.5 text-[10px] font-bold text-white"
                                        >
                                          Elegir aeros…
                                        </button>
                                      </div>
                                    )}

                                    <select
                                      value={newInstChiroTech}
                                      onChange={(e) =>
                                        setNewInstChiroTech(e.target.value)
                                      }
                                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                    >
                                      <option value="">
                                        — Tecnólogo Quirópteros —
                                      </option>
                                      {[...DEFAULT_CHIROPTERA_TECHNOLOGISTS]
                                        .sort((a, b) => a.localeCompare(b, 'es'))
                                        .map((t) => (
                                          <option key={t} value={t}>
                                            {t}
                                          </option>
                                        ))}
                                    </select>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        )}

                        {newInstType === 'pv' &&
                          importSection !== 'wind_turbines' && (
                            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white/80 p-3.5 sm:grid-cols-5 dark:border-[#223042] dark:bg-[#182230]">
                              <div>
                                <label className="block text-[11px] font-semibold">
                                  Nº CTs
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={newInstPvCts}
                                  onChange={(e) =>
                                    setNewInstPvCts(e.target.value)
                                  }
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold">
                                  Nº Inversores
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={newInstPvInverters}
                                  onChange={(e) =>
                                    setNewInstPvInverters(e.target.value)
                                  }
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold">
                                  Nº StringBox
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={newInstPvStringBoxes}
                                  onChange={(e) =>
                                    setNewInstPvStringBoxes(e.target.value)
                                  }
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold">
                                  Nº Trackers
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={newInstPvTrackers}
                                  onChange={(e) =>
                                    setNewInstPvTrackers(e.target.value)
                                  }
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold">
                                  Paneles solares
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={newInstPvPanels}
                                  onChange={(e) =>
                                    setNewInstPvPanels(e.target.value)
                                  }
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-white"
                                />
                              </div>
                            </div>
                          )}

                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300">
                            Observaciones de la instalación (opcional)
                          </label>
                          <input
                            type="text"
                            value={newInstNotes}
                            onChange={(e) => setNewInstNotes(e.target.value)}
                            placeholder="Notas generales de la planta…"
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              {/* Resumen numérico */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <span className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Nuevos válidos
                  </span>
                  <span className="text-xl font-extrabold text-emerald-800 dark:text-emerald-200">
                    +{planSummaryStats.addCount}
                  </span>
                </div>
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3">
                  <span className="block text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                    Modificaciones
                  </span>
                  <span className="text-xl font-extrabold text-sky-800 dark:text-sky-200">
                    ~{planSummaryStats.modCount}
                  </span>
                </div>
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                  <span className="block text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    Duplicados / Errores pendientes
                  </span>
                  <span className="text-xl font-extrabold text-amber-900 dark:text-amber-200">
                    {planSummaryStats.unresolvedDuplicates +
                      planSummaryStats.unresolvedErrors}
                  </span>
                </div>
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3">
                  <span className="block text-[11px] font-semibold text-red-700 dark:text-red-300">
                    Bajas detectadas
                  </span>
                  <span className="text-xl font-extrabold text-red-800 dark:text-red-200">
                    {diffModalPlan.deleted.length}
                  </span>
                </div>
              </div>

              {diffModalPlan.domain === 'turbines' && (
                <div className="rounded-xl border border-sky-500/35 bg-sky-500/10 p-3 text-xs text-sky-950 dark:text-sky-100">
                  <span className="font-bold">
                    Conversión automática «AE + número»:
                  </span>{' '}
                  Vas a añadir{' '}
                  <strong>{planSummaryStats.addCount} aerogenerador(es)</strong>{' '}
                  nuevos
                  {planSummaryStats.modCount > 0
                    ? ` (y actualizar ${planSummaryStats.modCount})`
                    : ''}
                  . Ejemplo de cómo se verá el nombre en el sistema:{' '}
                  <code className="rounded bg-sky-950/15 px-2 py-0.5 font-mono font-bold dark:bg-sky-400/15">
                    {(() => {
                      const samples = diffModalPlan.entries
                        .filter((e) => e.duplicateResolution !== 'skip_row')
                        .slice(0, 3)
                        .map(
                          (e) =>
                            `${String(e.payload.rawExcelNumber ?? '1')} → ${e.title}`
                        );
                      return samples.length > 0
                        ? samples.join('  |  ')
                        : '1 → AE01  |  2 → AE02  |  10 → AE10';
                    })()}
                  </code>
                </div>
              )}

              {/* Atajo rápido cuando se carga una plantilla rellena con registros ya existentes en la app */}
              {planSummaryStats.dbDuplicatesCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/45 bg-amber-500/10 p-3">
                  <div className="space-y-0.5">
                    <span className="block font-bold text-amber-900 dark:text-amber-200">
                      Se han detectado {planSummaryStats.dbDuplicatesCount} registro(s) que ya existen en la aplicación.
                    </span>
                    <span className="block text-[11px] text-amber-800 dark:text-amber-300">
                      Para evitar duplicados, puedes corregir su nombre/código abajo, omitirlos o autorizar actualizar los existentes (si cargaste una plantilla rellena editada):
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        handleSetAllDbDuplicatesResolution('update_existing')
                      }
                      className="rounded-lg bg-sky-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-sky-500"
                    >
                      Actualizar existentes (~)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleSetAllDbDuplicatesResolution('skip_row')
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
                    >
                      Omitir todos los duplicados
                    </button>
                  </div>
                </div>
              )}

              {/* Control de bajas cuando faltan elementos respecto a la base actual */}
              {diffModalPlan.deleted.length > 0 && (
                <div className="space-y-2 rounded-xl border border-red-500/35 bg-red-500/[0.06] dark:bg-[#182230] p-3.5">
                  <span className="block font-bold text-slate-900 dark:text-white">
                    Hay {diffModalPlan.deleted.length} elemento(s) registrados en la app que no aparecen en esta plantilla (o marcados con ELIMINAR):
                  </span>
                  <div className="flex flex-col gap-1.5 sm:flex-row sm:gap-4">
                    <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                      <input
                        type="radio"
                        checked={!applyDeletionsInDiff}
                        onChange={() => setApplyDeletionsInDiff(false)}
                      />
                      <span>Conservar elementos existentes (no eliminar)</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-red-700 dark:text-red-300">
                      <input
                        type="radio"
                        checked={applyDeletionsInDiff}
                        onChange={() => {
                          setApplyDeletionsInDiff(true);
                          if (!deleteChallengeCode) {
                            setDeleteChallengeCode(generateChallengeCode(5));
                          }
                        }}
                      />
                      <span>
                        Eliminar esos {diffModalPlan.deleted.length} elemento(s)
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {/* Listado detallado fila por fila con validación, subsanación en vivo de duplicados y reparto multi-tecnólogo */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 p-3.5 dark:border-[#223042]">
                {diffModalPlan.entries.map((it) => {
                  const isSkipped = it.duplicateResolution === 'skip_row';
                  const isBlockedDup =
                    it.duplicateResolution === 'block_until_resolved';
                  const isApprovedUpdate =
                    it.duplicateKind === 'existing_in_db' &&
                    it.duplicateResolution === 'update_existing';
                  const windTechs =
                    diffModalPlan.domain === 'installations' &&
                    diffModalPlan.installationKind === 'wind'
                      ? ((it.payload.turbineTechnologists as string[]) ?? [])
                      : [];
                  const windTurbineCount =
                    Number(it.payload.turbineCount) || 0;
                  const techAssignMap =
                    (it.payload.turbineTechAssignments as Record<
                      string,
                      string
                    >) ?? {};

                  return (
                    <div
                      key={it.key}
                      className={`space-y-2 rounded-xl border p-3 ${
                        isSkipped
                          ? 'border-slate-200 bg-slate-100/70 opacity-60 dark:border-[#223042] dark:bg-[#182230]'
                          : isBlockedDup || it.validationErrors.length > 0
                            ? 'border-amber-500/60 bg-amber-500/10'
                            : isApprovedUpdate || it.action === 'modify'
                              ? 'border-sky-500/40 bg-sky-500/[0.07] dark:bg-[#182230]'
                              : 'border-emerald-500/40 bg-emerald-500/[0.07] dark:bg-[#182230]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] text-slate-400">
                              Fila {it.rowIndex}
                            </span>
                            <span className="font-bold text-slate-900 dark:text-white">
                              {it.title}
                            </span>
                            {isSkipped ? (
                              <span className="rounded bg-slate-500/20 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                                OMITIDO
                              </span>
                            ) : isBlockedDup ? (
                              <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-700 dark:text-red-300">
                                DUPLICADO BLOQUEADO
                              </span>
                            ) : isApprovedUpdate || it.action === 'modify' ? (
                              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 dark:text-sky-200">
                                MODIFICACIÓN (~)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-200">
                                <Plus className="h-2.5 w-2.5" /> NUEVO
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                            {it.detail}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {(diffModalPlan.domain === 'installations' ||
                            diffModalPlan.domain === 'turbines') &&
                            !isSkipped && (
                              <>
                                {isBlockedDup ||
                                manuallyEditingKeys.has(it.key) ? (
                                  <div className="inline-flex items-center gap-1">
                                    <input
                                      type="text"
                                      value={renameDrafts[it.key] ?? it.title}
                                      onChange={(e) =>
                                        setRenameDrafts((prev) => ({
                                          ...prev,
                                          [it.key]: e.target.value,
                                        }))
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          handleApplyRenameDraft(it.key);
                                        }
                                      }}
                                      placeholder={
                                        diffModalPlan.domain === 'turbines'
                                          ? 'Ej. 12 ó AE12…'
                                          : 'Nuevo nombre…'
                                      }
                                      className="w-36 rounded-lg border border-amber-500 bg-white px-2 py-1 font-mono text-[11px] font-bold text-slate-900 dark:bg-[#182230] dark:text-white"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleApplyRenameDraft(it.key)
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-slate-950 hover:bg-emerald-400"
                                    >
                                      <Check className="h-3 w-3" />
                                      <span>Aplicar</span>
                                    </button>
                                    {!isBlockedDup && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setManuallyEditingKeys((prev) => {
                                            const next = new Set(prev);
                                            next.delete(it.key);
                                            return next;
                                          })
                                        }
                                        className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10px] text-slate-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                                      >
                                        Cancelar
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openManualEditForEntry(it)}
                                    title="Volver a editar el nombre o número de esta fila"
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
                                  >
                                    <Pencil className="h-2.5 w-2.5" />
                                    <span>Editar nombre</span>
                                  </button>
                                )}
                              </>
                            )}

                          {it.duplicateKind === 'existing_in_db' && (
                            <button
                              type="button"
                              onClick={() =>
                                handleSetDuplicateResolution(
                                  it.key,
                                  'update_existing'
                                )
                              }
                              className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                                isApprovedUpdate
                                  ? 'bg-sky-600 text-white'
                                  : 'border border-sky-500/50 bg-sky-500/10 text-sky-800 dark:text-sky-300'
                              }`}
                            >
                              Actualizar existente
                            </button>
                          )}

                          {(it.duplicateKind || isBlockedDup || isSkipped) && (
                            <button
                              type="button"
                              onClick={() =>
                                handleSetDuplicateResolution(
                                  it.key,
                                  isSkipped
                                    ? 'block_until_resolved'
                                    : 'skip_row'
                                )
                              }
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
                            >
                              {isSkipped ? 'Reactivar fila' : 'Omitir fila'}
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Errores de validación de campos del Excel */}
                      {it.validationErrors.length > 0 && !isSkipped && (
                        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 dark:text-red-300">
                          {it.validationErrors.map((err, eIdx) => (
                            <div key={eIdx}>• {err}</div>
                          ))}
                          <button
                            type="button"
                            onClick={() =>
                              handleSetDuplicateResolution(it.key, 'skip_row')
                            }
                            className="mt-1 underline"
                          >
                            Descartar esta fila con error
                          </button>
                        </div>
                      )}

                      {!isSkipped &&
                        (it.validationWarnings?.length ?? 0) > 0 && (
                          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 dark:text-amber-200">
                            {it.validationWarnings!.map((w, wIdx) => (
                              <div key={wIdx}>⚠ {w}</div>
                            ))}
                          </div>
                        )}

                      {!isSkipped && diffModalPlan.domain === 'network' && (() => {
                        const netP = it.payload as unknown as NetworkRowPayload;
                        const isExpanded = expandedNetEditKeys.has(it.key);

                        const existingPeerNames = diffModalPlan.targetInstallationId
                          ? allDevicesInDb
                              .filter(
                                (d) =>
                                  d.installationId ===
                                    diffModalPlan.targetInstallationId &&
                                  d.role !== 'device_cluster' &&
                                  normalizeForSearch(d.name) !==
                                    normalizeForSearch(it.title)
                              )
                              .map((d) => d.name)
                          : [];
                        const planPeerNames = diffModalPlan.entries
                          .filter(
                            (peer) =>
                              peer.key !== it.key &&
                              peer.duplicateResolution !== 'skip_row'
                          )
                          .map((peer) => peer.title);
                        const uniquePeers = Array.from(
                          new Set([...planPeerNames, ...existingPeerNames])
                        ).sort((a, b) => a.localeCompare(b, 'es'));

                        const uniqueHosts = uniquePeers.filter((hName) => {
                          const peerEntry = diffModalPlan.entries.find(
                            (pe) =>
                              normalizeForSearch(pe.title) ===
                              normalizeForSearch(hName)
                          );
                          return !(
                            peerEntry?.payload?.unifyHostName as
                              | string
                              | undefined
                          );
                        });

                        const existingCabNames = diffModalPlan.targetInstallationId
                          ? allGroupsInDb
                              .filter(
                                (g) =>
                                  g.installationId ===
                                  diffModalPlan.targetInstallationId
                              )
                              .map((g) => g.name)
                          : [];
                        const planCabNames = diffModalPlan.entries
                          .map(
                            (pe) =>
                              (pe.payload.cabinetName as string | undefined) ??
                              ''
                          )
                          .filter(Boolean);
                        const uniqueCabinets = Array.from(
                          new Set([...existingCabNames, ...planCabNames])
                        ).sort((a, b) => a.localeCompare(b, 'es'));

                        return (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/90 bg-white/80 px-2.5 py-1.5 text-[11px] dark:border-[#2a3a4e] dark:bg-[#121a24]">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-slate-600 dark:text-slate-300">
                                  Equipo físico anfitrión:
                                </span>
                                <select
                                  value={netP.unifyHostName ?? ''}
                                  onChange={(e) =>
                                    handleSetNetworkEntryUnifyHost(
                                      it.key,
                                      e.target.value
                                    )
                                  }
                                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                >
                                  <option value="">— Equipo independiente —</option>
                                  {uniqueHosts.map((hName) => (
                                    <option key={hName} value={hName}>
                                      Unificado en: {hName}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedNetEditKeys((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(it.key)) next.delete(it.key);
                                    else next.add(it.key);
                                    return next;
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/45 bg-sky-500/10 px-2.5 py-1 text-[10.5px] font-bold text-sky-800 hover:bg-sky-500/20 dark:text-sky-300"
                              >
                                <Pencil className="h-3 w-3" />
                                <span>
                                  {isExpanded
                                    ? 'Ocultar edición de campos'
                                    : 'Editar campos (Armario, IPs, Bocas ETH, NAT)'}
                                </span>
                              </button>
                            </div>

                            {isExpanded && (
                              <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-sky-500/35 bg-white p-3 text-[11px] sm:grid-cols-2 lg:grid-cols-4 dark:bg-[#121a24]">
                                <div>
                                  <label className="block font-semibold text-slate-600 dark:text-slate-300">
                                    Dispositivo *
                                  </label>
                                  <input
                                    type="text"
                                    value={netP.name}
                                    onChange={(e) =>
                                      handlePatchNetworkEntryPayload(
                                        it.key,
                                        (c) => ({ ...c, name: e.target.value })
                                      )
                                    }
                                    className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                  />
                                </div>

                                <div>
                                  <label className="block font-semibold text-slate-600 dark:text-slate-300">
                                    Tipo / Rol *
                                  </label>
                                  <select
                                    value={netP.role}
                                    onChange={(e) =>
                                      handlePatchNetworkEntryPayload(
                                        it.key,
                                        (c) => ({
                                          ...c,
                                          role: e.target.value as DeviceRole,
                                        })
                                      )
                                    }
                                    className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                  >
                                    {SELECTABLE_DEVICE_ROLES.map((r) => (
                                      <option key={r} value={r}>
                                        {DEVICE_ROLE_LABELS[r]}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div>
                                  <label className="block font-semibold text-slate-600 dark:text-slate-300">
                                    Armario
                                  </label>
                                  <input
                                    type="text"
                                    list={`cab-list-${it.key}`}
                                    value={netP.cabinetName ?? ''}
                                    onChange={(e) =>
                                      handlePatchNetworkEntryPayload(
                                        it.key,
                                        (c) => ({
                                          ...c,
                                          cabinetName:
                                            e.target.value || undefined,
                                        })
                                      )
                                    }
                                    placeholder="Sin armario"
                                    className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                  />
                                  <datalist id={`cab-list-${it.key}`}>
                                    {uniqueCabinets.map((cn) => (
                                      <option key={cn} value={cn} />
                                    ))}
                                  </datalist>
                                </div>

                                <div>
                                  <label className="block font-semibold text-slate-600 dark:text-slate-300">
                                    Proveedor / Modelo
                                  </label>
                                  <div className="mt-0.5 flex gap-1">
                                    <input
                                      type="text"
                                      value={netP.vendor}
                                      placeholder="Proveedor"
                                      onChange={(e) =>
                                        handlePatchNetworkEntryPayload(
                                          it.key,
                                          (c) => ({
                                            ...c,
                                            vendor: e.target.value,
                                          })
                                        )
                                      }
                                      className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-1 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                    />
                                    <input
                                      type="text"
                                      value={netP.model ?? ''}
                                      placeholder="Modelo"
                                      onChange={(e) =>
                                        handlePatchNetworkEntryPayload(
                                          it.key,
                                          (c) => ({
                                            ...c,
                                            model: e.target.value || undefined,
                                          })
                                        )
                                      }
                                      className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-1 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                    />
                                  </div>
                                </div>

                                <div>
                                  <label className="block font-semibold text-slate-600 dark:text-slate-300">
                                    IP CORP y Prefijo/Mask
                                  </label>
                                  <div className="mt-0.5 flex gap-1">
                                    <input
                                      type="text"
                                      value={netP.ipCorp?.address ?? ''}
                                      placeholder="10.205.33.8"
                                      onChange={(e) => {
                                        const addr = e.target.value.trim();
                                        handlePatchNetworkEntryPayload(
                                          it.key,
                                          (c) => ({
                                            ...c,
                                            ipCorp: addr
                                              ? {
                                                  address: addr,
                                                  prefixLength:
                                                    c.ipCorp?.prefixLength ?? 28,
                                                }
                                              : null,
                                          })
                                        );
                                      }}
                                      className="w-2/3 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                    />
                                    <input
                                      type="text"
                                      value={
                                        netP.ipCorp
                                          ? `/${netP.ipCorp.prefixLength}`
                                          : ''
                                      }
                                      placeholder="/28"
                                      onChange={(e) => {
                                        const p = parsePrefixOrMask(
                                          e.target.value
                                        );
                                        if (p !== null && netP.ipCorp) {
                                          handlePatchNetworkEntryPayload(
                                            it.key,
                                            (c) => ({
                                              ...c,
                                              ipCorp: c.ipCorp
                                                ? {
                                                    ...c.ipCorp,
                                                    prefixLength: p,
                                                  }
                                                : null,
                                            })
                                          );
                                        }
                                      }}
                                      title={
                                        netP.ipCorp
                                          ? computeNetworkFromIpAndPrefix(
                                              0,
                                              netP.ipCorp.prefixLength
                                            ).subnetMask
                                          : ''
                                      }
                                      className="w-1/3 rounded-lg border border-slate-300 bg-white px-1.5 py-1 font-mono dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                    />
                                  </div>
                                </div>

                                <div>
                                  <label className="block font-semibold text-slate-600 dark:text-slate-300">
                                    IP Local y Prefijo/Mask
                                  </label>
                                  <div className="mt-0.5 flex gap-1">
                                    <input
                                      type="text"
                                      value={netP.ipLocal?.address ?? ''}
                                      placeholder="10.223.78.100"
                                      onChange={(e) => {
                                        const addr = e.target.value.trim();
                                        handlePatchNetworkEntryPayload(
                                          it.key,
                                          (c) => ({
                                            ...c,
                                            ipLocal: addr
                                              ? {
                                                  address: addr,
                                                  prefixLength:
                                                    c.ipLocal?.prefixLength ?? 24,
                                                }
                                              : null,
                                          })
                                        );
                                      }}
                                      className="w-2/3 rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                    />
                                    <input
                                      type="text"
                                      value={
                                        netP.ipLocal
                                          ? `/${netP.ipLocal.prefixLength}`
                                          : ''
                                      }
                                      placeholder="/24"
                                      onChange={(e) => {
                                        const p = parsePrefixOrMask(
                                          e.target.value
                                        );
                                        if (p !== null && netP.ipLocal) {
                                          handlePatchNetworkEntryPayload(
                                            it.key,
                                            (c) => ({
                                              ...c,
                                              ipLocal: c.ipLocal
                                                ? {
                                                    ...c.ipLocal,
                                                    prefixLength: p,
                                                  }
                                                : null,
                                            })
                                          );
                                        }
                                      }}
                                      className="w-1/3 rounded-lg border border-slate-300 bg-white px-1.5 py-1 font-mono dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                    />
                                  </div>
                                </div>

                                <div>
                                  <label className="block font-semibold text-slate-600 dark:text-slate-300">
                                    Enlace ETH (Mi Boca ↔ Equipo ↔ Boca Dest.)
                                  </label>
                                  <div className="mt-0.5 flex gap-1">
                                    <select
                                      value={netP.ethLocalPort ?? ''}
                                      onChange={(e) =>
                                        handlePatchNetworkEntryPayload(
                                          it.key,
                                          (c) => ({
                                            ...c,
                                            ethLocalPort: normalizeEthPortLabel(
                                              e.target.value
                                            ),
                                          })
                                        )
                                      }
                                      className="w-20 rounded-lg border border-slate-300 bg-white px-1 py-1 font-mono dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                    >
                                      <option value="">Boca</option>
                                      {Array.from({ length: 48 }, (_, i) => (
                                        <option
                                          key={i + 1}
                                          value={`ETH ${i + 1}`}
                                        >
                                          ETH {i + 1}
                                        </option>
                                      ))}
                                    </select>
                                    <select
                                      value={netP.connectedToDeviceName ?? ''}
                                      onChange={(e) =>
                                        handlePatchNetworkEntryPayload(
                                          it.key,
                                          (c) => ({
                                            ...c,
                                            connectedToDeviceName:
                                              e.target.value || undefined,
                                          })
                                        )
                                      }
                                      className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-1.5 py-1 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                    >
                                      <option value="">Conectado a…</option>
                                      {uniquePeers.map((pn) => (
                                        <option key={pn} value={pn}>
                                          {pn}
                                        </option>
                                      ))}
                                    </select>
                                    <select
                                      value={netP.ethRemotePort ?? ''}
                                      onChange={(e) =>
                                        handlePatchNetworkEntryPayload(
                                          it.key,
                                          (c) => ({
                                            ...c,
                                            ethRemotePort:
                                              normalizeEthPortLabel(
                                                e.target.value
                                              ),
                                          })
                                        )
                                      }
                                      className="w-20 rounded-lg border border-slate-300 bg-white px-1 py-1 font-mono dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                    >
                                      <option value="">Dest.</option>
                                      {Array.from({ length: 48 }, (_, i) => (
                                        <option
                                          key={i + 1}
                                          value={`ETH ${i + 1}`}
                                        >
                                          ETH {i + 1}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>

                                <div>
                                  <label className="block font-semibold text-slate-600 dark:text-slate-300">
                                    NAT y Dispositivo que hace NAT
                                  </label>
                                  <div className="mt-0.5 flex items-center gap-1.5">
                                    <select
                                      value={netP.hasNat ? 'SI' : 'NO'}
                                      onChange={(e) => {
                                        const yes = e.target.value === 'SI';
                                        handlePatchNetworkEntryPayload(
                                          it.key,
                                          (c) => ({
                                            ...c,
                                            hasNat: yes,
                                            natDeviceName: yes
                                              ? c.natDeviceName
                                              : undefined,
                                          })
                                        );
                                      }}
                                      className="w-16 rounded-lg border border-slate-300 bg-white px-1.5 py-1 font-bold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                    >
                                      <option value="NO">NO</option>
                                      <option value="SI">SI</option>
                                    </select>
                                    <select
                                      disabled={!netP.hasNat}
                                      value={netP.natDeviceName ?? ''}
                                      onChange={(e) =>
                                        handlePatchNetworkEntryPayload(
                                          it.key,
                                          (c) => ({
                                            ...c,
                                            hasNat: Boolean(e.target.value) || c.hasNat,
                                            natDeviceName:
                                              e.target.value || undefined,
                                          })
                                        )
                                      }
                                      className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-1.5 py-1 disabled:opacity-45 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                                    >
                                      <option value="">Dispositivo NAT…</option>
                                      {uniquePeers.map((pn) => (
                                        <option key={pn} value={pn}>
                                          {pn}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Si es Parque Eólico con VARIOS TECNÓLOGOS, permitir asignar qué aeros pertenecen a cada tecnólogo aquí mismo */}
                      {!isSkipped &&
                        windTechs.length > 1 &&
                        windTurbineCount > 0 && (
                          <div className="space-y-1.5 rounded-xl border border-emerald-500/35 bg-white/90 p-2.5 dark:bg-[#182230]">
                            <span className="block text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                              Varios tecnólogos detectados ({windTechs.join(', ')}) — Selecciona qué aeros pertenecen a cada uno:
                            </span>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {windTechs.map((tName) => (
                                <div
                                  key={tName}
                                  className="rounded-lg border border-slate-200 bg-slate-50 p-2 dark:border-[#223042] dark:bg-[#182230]"
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="font-bold text-slate-800 dark:text-slate-200">
                                      {tName}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setMultiTechChecklistState({
                                          entryKey: it.key,
                                          techName: tName,
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2 py-0.5 text-[10px] font-bold text-slate-950 hover:bg-emerald-400"
                                    >
                                      <ListChecks className="h-3 w-3" />
                                      <span>Asignar aeros…</span>
                                    </button>
                                  </div>
                                  <p className="mt-1 font-mono text-[10px] text-slate-600 dark:text-slate-400">
                                    {techAssignMap[tName] ||
                                      'Sin aeros asignados aún'}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                    </div>
                  );
                })}

                {diffModalPlan.deleted.map((it) => (
                  <div
                    key={it.key}
                    className={`flex items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 ${
                      applyDeletionsInDiff
                        ? 'bg-red-500/15'
                        : 'bg-slate-100 opacity-60 dark:bg-[#182230]'
                    }`}
                  >
                    <div>
                      <span className="font-bold text-red-700 dark:text-red-300">
                        - {it.title}
                      </span>
                      <span className="block text-[11px] text-slate-600 dark:text-slate-400">
                        {it.detail}
                      </span>
                    </div>
                    <span className="shrink-0 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-800 dark:text-red-200">
                      {applyDeletionsInDiff ? 'SE ELIMINARÁ' : 'SE CONSERVA'}
                    </span>
                  </div>
                ))}
              </div>

              {/* Código aleatorio obligatorio cuando se autorizan eliminaciones */}
              {applyDeletionsInDiff && diffModalPlan.deleted.length > 0 && (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3.5">
                  <div className="flex items-center gap-2 font-bold text-red-700 dark:text-red-300">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    <span>
                      Confirmación de seguridad para eliminar ({diffModalPlan.deleted.length}): escribe el código{' '}
                      <code className="rounded bg-red-950 px-2 py-0.5 font-mono text-sm tracking-widest text-white">
                        {deleteChallengeCode}
                      </code>
                    </span>
                  </div>
                  <input
                    type="text"
                    value={typedChallengeCode}
                    onChange={(e) =>
                      setTypedChallengeCode(e.target.value.toUpperCase())
                    }
                    placeholder={`Escribe ${deleteChallengeCode} para autorizar las bajas`}
                    className="mt-2 w-full max-w-xs rounded-xl border border-red-400 bg-white px-3 py-1.5 font-mono text-xs uppercase dark:bg-[#182230] dark:text-white"
                  />
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-[#223042]">
              <button
                type="button"
                onClick={() => {
                  setDiffModalPlan(null);
                  setSheets([]);
                  setLoadedFileName(null);
                }}
                className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs font-bold text-red-700 hover:bg-red-500/20 dark:text-red-300"
              >
                Rechazar carga
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDiffModalPlan(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
                >
                  Volver a vista previa
                </button>
                <button
                  type="button"
                  disabled={
                    importing ||
                    planSummaryStats.unresolvedDuplicates > 0 ||
                    planSummaryStats.unresolvedErrors > 0 ||
                    (!diffModalPlan.targetInstallationExists &&
                      diffModalPlan.domain !== 'installations' &&
                      (!newInstName.trim() ||
                        Boolean(matchedExistingByNewName) ||
                        Boolean(matchedExistingByNewCode))) ||
                    (applyDeletionsInDiff &&
                      diffModalPlan.deleted.length > 0 &&
                      typedChallengeCode.trim().toUpperCase() !==
                        deleteChallengeCode)
                  }
                  onClick={() => void handleConfirmApplyDiffPlan()}
                  className="rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                >
                  {importing
                    ? 'Aplicando cambios…'
                    : planSummaryStats.unresolvedDuplicates > 0
                      ? `Resuelve ${planSummaryStats.unresolvedDuplicates} duplicado(s) primero`
                      : 'Aceptar y Aplicar Cambios'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {newInstFaunaPickerMode && (
        <TurbineChecklistPickerModal
          open
          title={
            newInstFaunaPickerMode === 'avi_auto'
              ? 'Seleccionar aerogeneradores — Avifauna AUTOMÁTICA'
              : newInstFaunaPickerMode === 'avi_manual'
                ? 'Seleccionar aerogeneradores — Avifauna MANUAL'
                : 'Seleccionar aerogeneradores — Quirópteros'
          }
          subtitle="Marca los aerogeneradores de la nueva instalación equipados con este sistema:"
          totalTurbineCount={Number(newInstTurbineCount) || 20}
          selectedListString={
            newInstFaunaPickerMode === 'avi_auto'
              ? newInstAviAutoList
              : newInstFaunaPickerMode === 'avi_manual'
                ? newInstAviManualList
                : newInstChiroList
          }
          lockedListString={
            newInstFaunaPickerMode === 'avi_auto'
              ? newInstAviManualList
              : newInstFaunaPickerMode === 'avi_manual'
                ? newInstAviAutoList
                : ''
          }
          lockedReasonLabel={
            newInstFaunaPickerMode === 'avi_auto'
              ? 'En Manual'
              : 'En Automática'
          }
          onAccept={(nextStr) => {
            if (newInstFaunaPickerMode === 'avi_auto') {
              setNewInstAviAutoList(nextStr);
            } else if (newInstFaunaPickerMode === 'avi_manual') {
              setNewInstAviManualList(nextStr);
            } else {
              setNewInstChiroList(nextStr);
            }
            setNewInstFaunaPickerMode(null);
          }}
          onClose={() => setNewInstFaunaPickerMode(null)}
        />
      )}

      {/* Modal de checks para repartir aerogeneradores entre varios tecnólogos durante el análisis del Excel eólico */}
      {multiTechChecklistState && activeMultiTechEntry && (
        <TurbineChecklistPickerModal
          open
          title={`Asignar aerogeneradores al tecnólogo «${multiTechChecklistState.techName}» (${activeMultiTechEntry.title})`}
          subtitle="Los aerogeneradores ya asignados a otro tecnólogo de este mismo parque aparecen bloqueados con candado."
          totalTurbineCount={Number(activeMultiTechEntry.payload.turbineCount) || 25}
          existingTurbineCodes={[]}
          selectedListString={
            ((activeMultiTechEntry.payload.turbineTechAssignments as Record<
              string,
              string
            >) ?? {})[multiTechChecklistState.techName] ?? ''
          }
          lockedListString={Object.entries(
            (activeMultiTechEntry.payload.turbineTechAssignments as Record<
              string,
              string
            >) ?? {}
          )
            .filter(([k]) => k !== multiTechChecklistState.techName)
            .map(([, v]) => v)
            .filter(Boolean)
            .join(', ')}
          lockedReasonLabel="otro tecnólogo"
          onAccept={(nextStr) => {
            handleSaveMultiTechAssignmentInPlan(
              multiTechChecklistState.entryKey,
              multiTechChecklistState.techName,
              nextStr
            );
          }}
          onClose={() => setMultiTechChecklistState(null)}
        />
      )}
    </div>
  );
};
