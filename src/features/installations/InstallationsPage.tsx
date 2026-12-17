import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Archive,
  ArrowDownAZ,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  CheckSquare,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  ListChecks,
  MapPin,
  Network,
  Pencil,
  Plus,
  Search,
  Server,
  Settings2,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import {
  DEFAULT_AVIFAUNA_TECHNOLOGISTS,
  DEFAULT_CHIROPTERA_TECHNOLOGISTS,
  DEFAULT_INSTALLATION_COLUMNS,
  INSTALLATION_COLUMN_KEYS,
  INSTALLATION_COLUMN_LABELS,
  INSTALLATION_TYPES,
  INSTALLATION_TYPE_LABELS,
  VALIDATION_STATUSES,
  VALIDATION_STATUS_LABELS,
  WIND_TECHNOLOGISTS,
  type InstallationColumnKey,
  type InstallationType,
  type ValidationStatus,
} from '../../domain/models/catalogs';
import type { Installation } from '../../domain/models/entities';
import { db } from '../../storage/db';
import {
  installationRepository,
  type InstallationSummaryItem,
} from '../../storage/repositories/installationRepository';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { TablePaginationBar } from '../../components/ui/TablePaginationBar';
import { SpainLocationAutocomplete } from '../../components/ui/SpainLocationAutocomplete';
import {
  InstallationTypeBadge,
  renderIconBySpec,
} from '../../components/ui/DeviceIconBadge';
import {
  CustomFieldsEditor,
  customFieldRowsToRecord,
  recordToCustomFieldRows,
  type CustomFieldRow,
} from '../../components/ui/CustomFieldsEditor';
import { InstallationOverviewModal } from './InstallationOverviewModal';
import { TurbineChecklistPickerModal } from './TurbineChecklistPickerModal';
import {
  exportTableToExcelWithContext,
  exportTableToPdfWithContext,
} from '../../utils/contextualReportExport';
import { normalizeForSearch } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

const INST_EXPORT_COLUMNS = [
  { id: 'code', label: 'Código' },
  { id: 'name', label: 'Instalación / Parque' },
  { id: 'type', label: 'Tipología' },
  { id: 'location', label: 'Ubicación' },
  { id: 'evacuation', label: 'SET Evacuación / Cabecera' },
  { id: 'status', label: 'Estado' },
  { id: 'power', label: 'P. Nominal / Liberada (MW)' },
  { id: 'techDetails', label: 'Aeros / FV (CTs, Inv, Trackers)' },
  { id: 'avifauna', label: 'Avifauna y Quirópteros' },
  { id: 'counts', label: 'Equipos / Armarios / IPs' },
  { id: 'notes', label: 'Observaciones' },
];

type InstSortField = 'name' | 'type' | 'power' | 'devices' | 'updatedAt';
type SortDir = 'asc' | 'desc';

export const InstallationsPage: React.FC = () => {
  const { readOnly, settings, updateVisualPreferences } = useAppContext();
  const showIds = Boolean(settings?.showTechnicalIds);

  const activeColumns: InstallationColumnKey[] =
    settings?.installationColumns && settings.installationColumns.length > 0
      ? settings.installationColumns
      : DEFAULT_INSTALLATION_COLUMNS;

  const customWindTechs = settings?.customWindTechnologists ?? [];

  const [searchParams] = useSearchParams();
  const urlQueryParam = searchParams.get('q') ?? '';
  const [query, setQuery] = useState(urlQueryParam);
  useEffect(() => {
    if (urlQueryParam) setQuery(urlQueryParam);
  }, [urlQueryParam]);
  const [typeFilter, setTypeFilter] = useState<InstallationType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<ValidationStatus | 'all'>(
    'all'
  );
  const [sortField, setSortField] = useState<InstSortField>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [showColumnConfig, setShowColumnConfig] = useState(false);

  // Selección múltiple opcional también en Instalaciones
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  // Modal formulario alta / edición
  const [modalOpen, setModalOpen] = useState(false);
  const [editingInstallation, setEditingInstallation] =
    useState<Installation | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [type, setType] = useState<InstallationType>('wind');
  const [location, setLocation] = useState('');
  const [status, setStatus] = useState<ValidationStatus>('in_preparation');

  // Subestación de cabecera, SET de evacuación asociada y parques que evacúan en esta SET
  const [isHeaderSubstation, setIsHeaderSubstation] = useState(false);
  const [evacuationSubstationId, setEvacuationSubstationId] = useState('');
  const [evacuationSubstationName, setEvacuationSubstationName] = useState('');
  const [evacuatingParkIds, setEvacuatingParkIds] = useState<string[]>([]);

  // Potencias
  const [nominalPowerMw, setNominalPowerMw] = useState('');
  const [releasedPowerMw, setReleasedPowerMw] = useState('');

  // Eólica: Nº Aeros (sólo números en el desplegable), Tecnólogos + manuales con papelera, Avifauna y Quirópteros
  const [turbineCount, setTurbineCount] = useState('');
  const [selectedTechnologists, setSelectedTechnologists] = useState<string[]>(
    []
  );
  const [turbineTechAssignments, setTurbineTechAssignments] = useState<
    Record<string, string>
  >({});
  const [customTechInput, setCustomTechInput] = useState('');

  const [avifaunaEnabled, setAvifaunaEnabled] = useState(false);
  const [avifaunaScope, setAvifaunaScope] = useState<
    'specific' | 'all_auto' | 'all_manual'
  >('specific');
  const [avifaunaAutoList, setAvifaunaAutoList] = useState('');
  const [avifaunaManualList, setAvifaunaManualList] = useState('');
  const [avifaunaAutoTech, setAvifaunaAutoTech] = useState('');

  const [chiropteraEnabled, setChiropteraEnabled] = useState(false);
  const [chiropteraAll, setChiropteraAll] = useState(true);
  const [chiropteraAutoList, setChiropteraAutoList] = useState('');
  const [chiropteraTech, setChiropteraTech] = useState('');

  // Ventana emergente de checks para elegir aeros de Avifauna Auto / Manual / Quirópteros / Tecnólogo específico
  const [checklistTarget, setChecklistTarget] = useState<
    'avifauna_auto' | 'avifauna_manual' | 'chiroptera' | `tech:${string}` | null
  >(null);

  // Solar Fotovoltaica: CTs -> Inversores -> StringBox -> Trackers -> Paneles solares
  const [pvCtCount, setPvCtCount] = useState('');
  const [pvInvertersCount, setPvInvertersCount] = useState('');
  const [pvStringBoxesCount, setPvStringBoxesCount] = useState('');
  const [pvTrackersCount, setPvTrackersCount] = useState('');
  const [pvSolarPanelsCount, setPvSolarPanelsCount] = useState('');

  const [notes, setNotes] = useState('');
  const [customRows, setCustomRows] = useState<CustomFieldRow[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [overviewInstallation, setOverviewInstallation] =
    useState<Installation | null>(null);
  const [faunaSummaryPopup, setFaunaSummaryPopup] = useState<{
    installation: Installation;
    kind: 'avifauna' | 'chiroptera';
  } | null>(null);
  const [setParksDropdownOpen, setSetParksDropdownOpen] = useState(false);

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [selectedExportCols, setSelectedExportCols] = useState<string[]>(
    INST_EXPORT_COLUMNS.slice(0, 10).map((c) => c.id)
  );

  const [deleteTarget, setDeleteTarget] = useState<Installation | null>(null);
  const [instPage, setInstPage] = useState<number>(1);
  const [instPageSize, setInstPageSize] = useState<number>(50);

  const rawSummaries = useLiveQuery(
    () =>
      installationRepository.listSummaries({
        query,
        type: typeFilter,
        status: statusFilter,
      }),
    [query, typeFilter, statusFilter],
    []
  );

  const allInstallations = useLiveQuery(
    () => installationRepository.listAll(),
    [],
    []
  );

  const editingParkTurbines = useLiveQuery(
    async (): Promise<string[]> => {
      if (!editingInstallation) return [];
      const list = await db.windTurbines
        .where('installationId')
        .equals(editingInstallation.id)
        .toArray();
      return list.map((t) => t.turbineNumber);
    },
    [editingInstallation?.id],
    [] as string[]
  );

  const faunaPopupTurbines = useLiveQuery(
    async () => {
      if (!faunaSummaryPopup) return [];
      const list = await db.windTurbines
        .where('installationId')
        .equals(faunaSummaryPopup.installation.id)
        .toArray();
      return list.sort((a, b) =>
        a.turbineNumber.localeCompare(b.turbineNumber, 'es', { numeric: true })
      );
    },
    [faunaSummaryPopup?.installation.id],
    []
  );

  // Subestaciones disponibles para asociar evacuación y parques disponibles cuando se crea/edita una SET
  const substationCandidates = useMemo(
    () =>
      allInstallations.filter(
        (i) =>
          i.type === 'substation' &&
          (!editingInstallation || i.id !== editingInstallation.id)
      ),
    [allInstallations, editingInstallation]
  );

  const nonSubstationParks = useMemo(
    () =>
      allInstallations
        .filter(
          (i) =>
            i.type !== 'substation' &&
            (!editingInstallation || i.id !== editingInstallation.id)
        )
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [allInstallations, editingInstallation]
  );

  const availableWindTechOptions = useMemo(() => {
    const removedSet = new Set(settings?.removedDefaultWindTechnologists ?? []);
    return WIND_TECHNOLOGISTS.filter((t) => !removedSet.has(t)).sort((a, b) =>
      a.localeCompare(b, 'es', { sensitivity: 'base' })
    );
  }, [settings?.removedDefaultWindTechnologists]);

  const availableFaunaTechOptions = useMemo(() => {
    const removedSet = new Set(settings?.removedDefaultFaunaTechnologists ?? []);
    const defaults = DEFAULT_AVIFAUNA_TECHNOLOGISTS.filter(
      (t) => !removedSet.has(t)
    );
    return Array.from(
      new Set([...defaults, ...(settings?.customFaunaTechnologists ?? [])])
    ).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  }, [
    settings?.customFaunaTechnologists,
    settings?.removedDefaultFaunaTechnologists,
  ]);

  const availableChiropteraTechOptions = useMemo(() => {
    const removedSet = new Set(
      settings?.removedDefaultChiropteraTechnologists ?? []
    );
    const defaults = DEFAULT_CHIROPTERA_TECHNOLOGISTS.filter(
      (t) => !removedSet.has(t)
    );
    const customChiro =
      settings?.customChiropteraTechnologists ??
      settings?.customFaunaTechnologists ??
      [];
    return Array.from(new Set([...defaults, ...customChiro])).sort((a, b) =>
      a.localeCompare(b, 'es', { sensitivity: 'base' })
    );
  }, [
    settings?.customChiropteraTechnologists,
    settings?.customFaunaTechnologists,
    settings?.removedDefaultChiropteraTechnologists,
  ]);

  // Aviso inmediato si ya existe otra instalación con el mismo nombre o código
  const duplicateInstallationWarning = useMemo(() => {
    const nName = normalizeForSearch(name);
    const nCode = normalizeForSearch(code);
    if (!nName && !nCode) return undefined;
    return allInstallations.find((inst) => {
      if (editingInstallation && inst.id === editingInstallation.id) {
        return false;
      }
      if (nName && normalizeForSearch(inst.name) === nName) return true;
      if (nCode && inst.code && normalizeForSearch(inst.code) === nCode) {
        return true;
      }
      return false;
    });
  }, [allInstallations, code, editingInstallation, name]);

  const summaries = useMemo(() => {
    const arr = [...rawSummaries];
    arr.sort((a, b) => {
      let cmp = 0;
      if (sortField === 'name') {
        cmp = a.installation.name.localeCompare(b.installation.name, 'es', {
          numeric: true,
        });
      } else if (sortField === 'type') {
        cmp = INSTALLATION_TYPE_LABELS[a.installation.type].localeCompare(
          INSTALLATION_TYPE_LABELS[b.installation.type],
          'es'
        );
      } else if (sortField === 'power') {
        cmp =
          (a.installation.nominalPowerMw ?? -1) -
          (b.installation.nominalPowerMw ?? -1);
      } else if (sortField === 'devices') {
        cmp = a.visibleDevicesCount - b.visibleDevicesCount;
      } else {
        cmp = a.installation.updatedAt.localeCompare(b.installation.updatedAt);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return arr;
  }, [rawSummaries, sortDir, sortField]);

  const turbineCountOptions = Array.from({ length: 200 }, (_, i) => i + 1);

  const handleToggleColumn = (col: InstallationColumnKey) => {
    if (activeColumns.includes(col)) {
      if (activeColumns.length <= 1) return;
      void updateVisualPreferences({
        installationColumns: activeColumns.filter((c) => c !== col),
      });
    } else {
      void updateVisualPreferences({
        installationColumns: [...activeColumns, col],
      });
    }
  };

  const handleMoveColumn = (col: InstallationColumnKey, dir: -1 | 1) => {
    const idx = activeColumns.indexOf(col);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= activeColumns.length) return;
    const copy = [...activeColumns];
    const [rem] = copy.splice(idx, 1);
    copy.splice(target, 0, rem);
    void updateVisualPreferences({ installationColumns: copy });
  };

  const openCreateModal = () => {
    setEditingInstallation(null);
    setName('');
    setCode('');
    setType('wind');
    setLocation('');
    setStatus('in_preparation');
    setIsHeaderSubstation(false);
    setEvacuationSubstationId('');
    setEvacuationSubstationName('');
    setEvacuatingParkIds([]);
    setSetParksDropdownOpen(false);
    setNominalPowerMw('');
    setReleasedPowerMw('');
    setTurbineCount('');
    setSelectedTechnologists([]);
    setTurbineTechAssignments({});
    setCustomTechInput('');
    setAvifaunaEnabled(false);
    setAvifaunaScope('specific');
    setAvifaunaAutoList('');
    setAvifaunaManualList('');
    setAvifaunaAutoTech('');
    setChiropteraEnabled(false);
    setChiropteraAll(true);
    setChiropteraAutoList('');
    setChiropteraTech('');
    setPvCtCount('');
    setPvInvertersCount('');
    setPvStringBoxesCount('');
    setPvTrackersCount('');
    setPvSolarPanelsCount('');
    setNotes('');
    setCustomRows([]);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (inst: Installation) => {
    setEditingInstallation(inst);
    setName(inst.name);
    setCode(inst.code ?? '');
    setType(inst.type);
    setLocation(inst.location);
    setStatus(inst.status);
    setIsHeaderSubstation(Boolean(inst.isHeaderSubstation));
    setEvacuationSubstationId(inst.evacuationSubstationId ?? '');
    setEvacuationSubstationName(inst.evacuationSubstationName ?? '');
    setEvacuatingParkIds(
      allInstallations
        .filter((other) => other.evacuationSubstationId === inst.id)
        .map((other) => other.id)
    );
    setSetParksDropdownOpen(false);
    setNominalPowerMw(
      inst.nominalPowerMw !== undefined ? String(inst.nominalPowerMw) : ''
    );
    setReleasedPowerMw(
      inst.releasedPowerMw !== undefined ? String(inst.releasedPowerMw) : ''
    );
    setTurbineCount(
      inst.turbineCount !== undefined ? String(inst.turbineCount) : ''
    );

    const normalizedTechs = (inst.turbineTechnologists ?? []).map((t) =>
      t === 'Siemens Gamesa' ? 'Gamesa' : t
    );
    setSelectedTechnologists(Array.from(new Set(normalizedTechs)));
    setTurbineTechAssignments({ ...(inst.turbineTechAssignments ?? {}) });
    setCustomTechInput('');

    setAvifaunaEnabled(Boolean(inst.avifaunaConfig?.enabled));
    setAvifaunaScope(
      inst.avifaunaConfig?.allTurbinesAuto
        ? 'all_auto'
        : inst.avifaunaConfig?.allTurbinesManual
          ? 'all_manual'
          : 'specific'
    );
    setAvifaunaAutoList(inst.avifaunaConfig?.autoTurbinesList ?? '');
    setAvifaunaManualList(inst.avifaunaConfig?.manualTurbinesList ?? '');
    setAvifaunaAutoTech(inst.avifaunaConfig?.autoTechnologist ?? '');

    setChiropteraEnabled(Boolean(inst.chiropteraConfig?.enabled));
    setChiropteraAll(inst.chiropteraConfig?.allTurbinesAuto ?? true);
    setChiropteraAutoList(inst.chiropteraConfig?.autoTurbinesList ?? '');
    setChiropteraTech(inst.chiropteraConfig?.technologist ?? '');

    setPvCtCount(
      inst.pvConfig?.ctCount !== undefined ? String(inst.pvConfig.ctCount) : ''
    );
    setPvInvertersCount(
      inst.pvConfig?.invertersCount !== undefined
        ? String(inst.pvConfig.invertersCount)
        : ''
    );
    setPvStringBoxesCount(
      inst.pvConfig?.stringBoxesCount !== undefined
        ? String(inst.pvConfig.stringBoxesCount)
        : ''
    );
    setPvTrackersCount(
      inst.pvConfig?.trackersCount !== undefined
        ? String(inst.pvConfig.trackersCount)
        : ''
    );
    setPvSolarPanelsCount(
      inst.pvConfig?.solarPanelsCount !== undefined
        ? String(inst.pvConfig.solarPanelsCount)
        : ''
    );

    setNotes(inst.notes);
    setCustomRows(recordToCustomFieldRows(inst.customFields));
    setFormError(null);
    setModalOpen(true);
  };

  const toggleTechnologist = (tech: string) => {
    setSelectedTechnologists((prev) =>
      prev.includes(tech) ? prev.filter((t) => t !== tech) : [...prev, tech]
    );
  };

  const handleAddCustomTech = async () => {
    const clean = customTechInput.trim();
    if (!clean) return;
    if (!selectedTechnologists.includes(clean)) {
      setSelectedTechnologists((prev) => [...prev, clean]);
    }
    const isBuiltIn = (WIND_TECHNOLOGISTS as readonly string[]).includes(clean);
    if (!isBuiltIn && !customWindTechs.includes(clean)) {
      await updateVisualPreferences({
        customWindTechnologists: [...customWindTechs, clean],
      });
    }
    setCustomTechInput('');
  };

  const handleDeleteCustomTech = async (techToRemove: string) => {
    setSelectedTechnologists((prev) => prev.filter((t) => t !== techToRemove));
    await updateVisualPreferences({
      customWindTechnologists: customWindTechs.filter(
        (t) => t !== techToRemove
      ),
    });
  };

  // También mostrar como manuales con papelera cualquier tecnólogo ya guardado en este parque que no esté en WIND_TECHNOLOGISTS
  const allCustomTechsForModal = useMemo(() => {
    const builtInSet = new Set<string>(WIND_TECHNOLOGISTS);
    const merged = new Set<string>(customWindTechs);
    for (const t of selectedTechnologists) {
      if (!builtInSet.has(t)) merged.add(t);
    }
    return Array.from(merged);
  }, [customWindTechs, selectedTechnologists]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const customFields = customFieldRowsToRecord(customRows);
      if (duplicateInstallationWarning) {
        throw new Error(
          `Ya existe una instalación llamada «${duplicateInstallationWarning.name}»${duplicateInstallationWarning.code ? ` (${duplicateInstallationWarning.code})` : ''}. Revisa el nombre o código antes de guardar.`
        );
      }
      const nomMw =
        nominalPowerMw.trim() !== '' ? Number(nominalPowerMw) : undefined;
      // Si es una Subestación (SET), NO lleva Potencia Liberada
      const relMw =
        type !== 'substation' && releasedPowerMw.trim() !== ''
          ? Number(releasedPowerMw)
          : undefined;
      const tCount =
        type === 'wind' && turbineCount.trim() !== ''
          ? Number(turbineCount)
          : undefined;

      const pvConfig =
        type === 'pv'
          ? {
              ctCount: pvCtCount.trim() !== '' ? Number(pvCtCount) : undefined,
              invertersCount:
                pvInvertersCount.trim() !== ''
                  ? Number(pvInvertersCount)
                  : undefined,
              stringBoxesCount:
                pvStringBoxesCount.trim() !== ''
                  ? Number(pvStringBoxesCount)
                  : undefined,
              trackersCount:
                pvTrackersCount.trim() !== ''
                  ? Number(pvTrackersCount)
                  : undefined,
              solarPanelsCount:
                pvSolarPanelsCount.trim() !== ''
                  ? Number(pvSolarPanelsCount)
                  : undefined,
            }
          : undefined;

      const hasAutoAvifauna =
        avifaunaScope === 'all_auto' ||
        (avifaunaScope === 'specific' && avifaunaAutoList.trim().length > 0);

      const avifaunaConfig =
        type === 'wind' && avifaunaEnabled
          ? {
              enabled: true,
              allTurbinesAuto: avifaunaScope === 'all_auto',
              allTurbinesManual: avifaunaScope === 'all_manual',
              autoTurbinesList:
                avifaunaScope === 'specific' ? avifaunaAutoList.trim() : '',
              manualTurbinesList:
                avifaunaScope === 'specific' ? avifaunaManualList.trim() : '',
              autoTechnologist: hasAutoAvifauna
                ? avifaunaAutoTech.trim() || undefined
                : undefined,
            }
          : { enabled: false, autoTurbinesList: '', manualTurbinesList: '' };

      const chiropteraConfig =
        type === 'wind' && chiropteraEnabled
          ? {
              enabled: true,
              allTurbinesAuto: chiropteraAll,
              autoTurbinesList: chiropteraAll ? '' : chiropteraAutoList.trim(),
              technologist: chiropteraTech.trim() || undefined,
            }
          : { enabled: false, autoTurbinesList: '' };

      const cleanedTechAssignments: Record<string, string> = {};
      if (type === 'wind' && selectedTechnologists.length > 1) {
        for (const tName of selectedTechnologists) {
          if (turbineTechAssignments[tName]?.trim()) {
            cleanedTechAssignments[tName] = turbineTechAssignments[tName].trim();
          }
        }
      }

      const payload = {
        name,
        code,
        type,
        location,
        status,
        isHeaderSubstation:
          type === 'substation' ? isHeaderSubstation : false,
        evacuationSubstationId:
          type === 'substation' ? undefined : evacuationSubstationId || undefined,
        evacuationSubstationName:
          type === 'substation'
            ? undefined
            : evacuationSubstationName.trim() || undefined,
        nominalPowerMw: nomMw,
        releasedPowerMw: relMw,
        turbineCount: tCount,
        turbineTechnologists: type === 'wind' ? selectedTechnologists : [],
        turbineTechAssignments:
          Object.keys(cleanedTechAssignments).length > 0
            ? cleanedTechAssignments
            : undefined,
        pvConfig,
        avifaunaConfig,
        chiropteraConfig,
        notes,
        customFields,
      };

      let savedSubstationId: string | null = null;
      if (editingInstallation) {
        const upd = await installationRepository.update(
          editingInstallation.id,
          payload
        );
        if (upd.type === 'substation') savedSubstationId = upd.id;
      } else {
        const res = await installationRepository.create(payload);
        if (res.installation.type === 'substation') {
          savedSubstationId = res.installation.id;
        }
      }

      if (savedSubstationId) {
        await installationRepository.setParksEvacuatingIntoSubstation(
          savedSubstationId,
          isHeaderSubstation ? [] : evacuatingParkIds
        );
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Revisa los datos introducidos en el formulario.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    await installationRepository.deleteCascade(deleteTarget.id);
    setDeleteTarget(null);
  };

  const buildExportContextDescription = (): string => {
    const parts: string[] = [];
    parts.push(
      typeFilter === 'all'
        ? 'Todas las instalaciones'
        : `Tipología: ${INSTALLATION_TYPE_LABELS[typeFilter]}`
    );
    if (statusFilter !== 'all') {
      parts.push(`Estado: ${VALIDATION_STATUS_LABELS[statusFilter]}`);
    }
    if (query.trim()) {
      parts.push(`Filtro búsqueda: «${query.trim()}»`);
    }
    return parts.join('  |  ');
  };

  const formatInstallationExportRows = (list: InstallationSummaryItem[]) => {
    return list.map((item) => {
      const inst = item.installation;
      const aviParts: string[] = [];
      if (inst.avifaunaConfig?.enabled) {
        if (inst.avifaunaConfig.allTurbinesAuto) aviParts.push('Avifauna: Todos Auto');
        else if (inst.avifaunaConfig.allTurbinesManual) aviParts.push('Avifauna: Todos Manual');
        else {
          if (inst.avifaunaConfig.autoTurbinesList) {
            aviParts.push(`Avifauna Auto [${inst.avifaunaConfig.autoTurbinesList}]`);
          }
          if (inst.avifaunaConfig.manualTurbinesList) {
            aviParts.push(`Avifauna Manual [${inst.avifaunaConfig.manualTurbinesList}]`);
          }
        }
      }
      if (inst.chiropteraConfig?.enabled) {
        aviParts.push(
          inst.chiropteraConfig.allTurbinesAuto
            ? 'Quirópteros: Todos'
            : `Quirópteros [${inst.chiropteraConfig.autoTurbinesList}]`
        );
      }

      let techDetails = '—';
      if (inst.type === 'wind') {
        techDetails = `${inst.turbineCount ?? item.turbinesCount} aeros · ${(inst.turbineTechnologists ?? []).join(', ')}`;
      } else if (inst.type === 'pv' && inst.pvConfig) {
        techDetails = `${inst.pvConfig.ctCount ?? 0} CTs · ${inst.pvConfig.invertersCount ?? 0} Inv. · ${inst.pvConfig.stringBoxesCount ?? 0} SB · ${inst.pvConfig.trackersCount ?? 0} Trackers · ${inst.pvConfig.solarPanelsCount ?? 0} Paneles`;
      }

      return {
        code: inst.code ?? '',
        name: inst.name,
        type: INSTALLATION_TYPE_LABELS[inst.type],
        location: inst.location,
        evacuation: inst.isHeaderSubstation
          ? 'SET de Cabecera'
          : item.evacuationResolvedName ?? '—',
        status: VALIDATION_STATUS_LABELS[inst.status],
        power: `${inst.nominalPowerMw ?? '—'} MW / ${inst.releasedPowerMw ?? '—'} MW`,
        techDetails,
        avifauna: aviParts.join(' | '),
        counts: `${item.visibleDevicesCount} eq. / ${item.groupsCount} arm. / ${item.ipCount} IPs`,
        notes: inst.notes,
      } as Record<string, string>;
    });
  };

  const renderDataCell = (
    col: InstallationColumnKey,
    item: InstallationSummaryItem
  ) => {
    const inst = item.installation;
    switch (col) {
      case 'park':
        return (
          <div className="flex items-start gap-2.5">
            {selectionMode && (
              <input
                type="checkbox"
                checked={selectedIds.has(inst.id)}
                onChange={() => {
                  setSelectedIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(inst.id)) next.delete(inst.id);
                    else next.add(inst.id);
                    return next;
                  });
                }}
                className="mt-2 h-3.5 w-3.5 rounded text-emerald-500"
              />
            )}
            <InstallationTypeBadge
              type={inst.type}
              typeColors={settings?.installationTypeColors}
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOverviewInstallation(inst)}
                  className="truncate text-left text-sm font-bold text-slate-900 hover:text-emerald-600 hover:underline dark:text-white dark:hover:text-emerald-400"
                >
                  {inst.name}
                </button>
                {inst.code && (
                  <span className="rounded bg-slate-200/80 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-slate-700 dark:bg-[#212e40] dark:text-slate-300">
                    {inst.code}
                  </span>
                )}
                {inst.isHeaderSubstation && (
                  <span className="rounded bg-purple-500/15 px-1.5 py-0.2 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                    SET Cabecera
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>{INSTALLATION_TYPE_LABELS[inst.type]}</span>
                {inst.location && (
                  <span className="inline-flex items-center gap-0.5">
                    · <MapPin className="h-3 w-3" /> {inst.location}
                  </span>
                )}
                {showIds && (
                  <span className="font-mono">· #{inst.id.slice(0, 6)}</span>
                )}
              </div>
            </div>
          </div>
        );

      case 'powerTech':
        return (
          <div className="space-y-1">
            {(inst.nominalPowerMw !== undefined ||
              inst.releasedPowerMw !== undefined) && (
              <div className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                P.Nom: {inst.nominalPowerMw ?? '—'} MW · P.Lib:{' '}
                {inst.releasedPowerMw ?? '—'} MW
              </div>
            )}

            {inst.type === 'wind' && (
              <div className="space-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                <div>
                  <strong>
                    {inst.turbineCount ?? item.turbinesCount} aeros
                  </strong>
                  {inst.turbineTechnologists?.length
                    ? ` · ${inst.turbineTechnologists.join(', ')}`
                    : ''}
                </div>
                {inst.turbineTechAssignments &&
                  Object.keys(inst.turbineTechAssignments).length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {Object.entries(inst.turbineTechAssignments).map(
                        ([tName, listStr]) => (
                          <span
                            key={tName}
                            className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-[#212e40] dark:text-slate-300"
                          >
                            {tName}: {listStr}
                          </span>
                        )
                      )}
                    </div>
                  )}
              </div>
            )}

            {inst.type === 'pv' && inst.pvConfig && (
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                {inst.pvConfig.ctCount ?? 0} CTs ·{' '}
                {inst.pvConfig.invertersCount ?? 0} Inv. ·{' '}
                {inst.pvConfig.trackersCount ?? 0} Trackers
              </div>
            )}

            <div className="flex flex-wrap gap-1">
              {inst.avifaunaConfig?.enabled && (
                <button
                  type="button"
                  onClick={() =>
                    setFaunaSummaryPopup({
                      installation: inst,
                      kind: 'avifauna',
                    })
                  }
                  title="Ver resumen de Avifauna de este parque"
                  className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-700 transition hover:bg-sky-500/25 dark:text-sky-300"
                >
                  {renderIconBySpec('bird_avifauna', 'h-3 w-3')}
                  <span>Avifauna</span>
                </button>
              )}
              {inst.chiropteraConfig?.enabled && (
                <button
                  type="button"
                  onClick={() =>
                    setFaunaSummaryPopup({
                      installation: inst,
                      kind: 'chiroptera',
                    })
                  }
                  title="Ver resumen de Quirópteros de este parque"
                  className="inline-flex items-center gap-1 rounded bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold text-purple-700 transition hover:bg-purple-500/25 dark:text-purple-300"
                >
                  {renderIconBySpec('bat_chiroptera', 'h-3 w-3')}
                  <span>Quirópteros</span>
                </button>
              )}
            </div>
          </div>
        );

      case 'evacuationSubstation':
        return (
          <div className="space-y-0.5 text-xs text-slate-700 dark:text-slate-300">
            {inst.type === 'substation' ? (
              item.evacuatingParkNames.length > 0 ? (
                <span className="block text-[11px]">
                  Evacúan aquí:{' '}
                  <strong>{item.evacuatingParkNames.join(', ')}</strong>
                </span>
              ) : inst.isHeaderSubstation ? (
                <span className="text-slate-400">—</span>
              ) : (
                <span className="text-slate-400">Sin parques asociados</span>
              )
            ) : item.evacuationResolvedName ? (
              <span className="inline-flex items-center gap-1 rounded-lg bg-purple-500/10 px-2 py-0.5 text-[11px] font-bold text-purple-800 dark:text-purple-300">
                {item.evacuationResolvedName}
              </span>
            ) : (
              <span className="text-slate-400">—</span>
            )}
          </div>
        );

      case 'notes':
        return (
          <p className="line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
            {inst.notes || '—'}
          </p>
        );

      case 'statusInventory':
      default:
        return (
          <div>
            <StatusBadge status={inst.status} />
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {item.visibleDevicesCount} eq. · {item.groupsCount} arm. ·{' '}
              {item.ipCount} IPs
            </div>
          </div>
        );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Instalaciones
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Parques eólicos, plantas fotovoltaicas, SETs de cabecera/evacuación y centros de control.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5">
          {summaries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-1.5 dark:border-[#223042] dark:bg-[#182230]">
              <button
                type="button"
                disabled={readOnly}
                onClick={() => {
                  setSelectionMode((v) => {
                    if (v) setSelectedIds(new Set());
                    return !v;
                  });
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition ${
                  selectionMode
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>{selectionMode ? 'Salir selección' : 'Seleccionar'}</span>
              </button>

              <button
                type="button"
                onClick={() => setExportModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-white dark:text-sky-300 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Exportar Excel / PDF</span>
              </button>

              <button
                type="button"
                onClick={() => setShowColumnConfig((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>Columnas</span>
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={readOnly}
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>Nueva instalación</span>
          </button>
        </div>
      </div>

      {selectionMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-bold text-slate-900 dark:text-white">
              Seleccionadas: {selectedIds.size} instalación(es)
            </span>
            <button
              type="button"
              onClick={() =>
                setSelectedIds(new Set(summaries.map((s) => s.installation.id)))
              }
              className="font-semibold text-emerald-700 underline dark:text-emerald-300"
            >
              Marcar visibles
            </button>
          </div>
          <button
            type="button"
            disabled={selectedIds.size === 0 || readOnly}
            onClick={() => setConfirmBulkDelete(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-1.5 font-bold text-white hover:bg-red-500 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Eliminar seleccionadas ({selectedIds.size})</span>
          </button>
        </div>
      )}

      {showColumnConfig && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 text-xs shadow-sm dark:border-[#223042] dark:bg-[#121a24]">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2.5 dark:border-[#223042]">
            <span className="font-bold text-slate-900 dark:text-white">
              Columnas visibles en Instalaciones
            </span>
            <button
              type="button"
              onClick={() =>
                void updateVisualPreferences({
                  installationColumns: [...DEFAULT_INSTALLATION_COLUMNS],
                })
              }
              className="text-emerald-600 hover:underline dark:text-emerald-400"
            >
              Restaurar por defecto
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {activeColumns.map((col, idx) => (
              <div
                key={col}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 font-semibold text-slate-900 dark:text-white"
              >
                <input
                  type="checkbox"
                  checked
                  disabled={activeColumns.length <= 1}
                  onChange={() => handleToggleColumn(col)}
                />
                <span>{INSTALLATION_COLUMN_LABELS[col]}</span>
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => handleMoveColumn(col, -1)}
                  className="disabled:opacity-30"
                >
                  <ArrowLeft className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  disabled={idx === activeColumns.length - 1}
                  onClick={() => handleMoveColumn(col, 1)}
                  className="disabled:opacity-30"
                >
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            ))}
            {INSTALLATION_COLUMN_KEYS.filter(
              (k) => !activeColumns.includes(k)
            ).map((hiddenCol) => (
              <label
                key={hiddenCol}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-slate-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-400"
              >
                <input
                  type="checkbox"
                  checked={false}
                  onChange={() => handleToggleColumn(hiddenCol)}
                />
                <span>{INSTALLATION_COLUMN_LABELS[hiddenCol]}</span>
              </label>
            ))}
          </div>
        </section>
      )}

      {/* Filtros y Ordenación */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#223042] dark:bg-[#121a24]">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
              Búsqueda rápida
            </label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Nombre, código, tecnólogo, SET o provincia…"
                className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
              Tipología de planta
            </label>
            <select
              value={typeFilter}
              onChange={(e) =>
                setTypeFilter(e.target.value as InstallationType | 'all')
              }
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
            >
              <option value="all">Todas las tecnologías</option>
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
            <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
              Estado de validación
            </label>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as ValidationStatus | 'all')
              }
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
            >
              <option value="all">Todos los estados</option>
              {VALIDATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {VALIDATION_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
              Ordenación
            </label>
            <div className="mt-1 flex items-center gap-1.5">
              <ArrowDownAZ className="h-4 w-4 shrink-0 text-emerald-500" />
              <select
                value={`${sortField}:${sortDir}`}
                onChange={(e) => {
                  const [f, d] = e.target.value.split(':') as [
                    InstSortField,
                    SortDir,
                  ];
                  setSortField(f);
                  setSortDir(d);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
              >
                <option value="name:asc">Nombre (A → Z)</option>
                <option value="name:desc">Nombre (Z → A)</option>
                <option value="type:asc">Tipología (A → Z)</option>
                <option value="power:desc">Potencia MW (Mayor → Menor)</option>
                <option value="devices:desc">Nº Equipos (Mayor → Menor)</option>
                <option value="updatedAt:desc">Editadas más recientes</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* Tabla principal con iconos alineados sin huecos vacíos */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Instalaciones encontradas ({summaries.length})
        </h2>

        {summaries.length === 0 ? (
          <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-[#223042]">
            <Wind className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
              No hay instalaciones que coincidan con el filtro actual.
            </p>
          </div>
        ) : (
          <div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] tracking-wider text-slate-500 uppercase dark:border-[#223042] dark:text-slate-400">
                  {activeColumns.map((col) => (
                    <th
                      key={col}
                      onClick={() => {
                        const mapped: InstSortField =
                          col === 'park'
                            ? 'name'
                            : col === 'powerTech'
                              ? 'power'
                              : 'devices';
                        if (sortField === mapped) {
                          setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                        } else {
                          setSortField(mapped);
                          setSortDir('asc');
                        }
                      }}
                      className="cursor-pointer px-3 py-2.5 font-semibold first:pl-0 hover:text-emerald-500"
                    >
                      <span className="inline-flex items-center gap-1">
                        {INSTALLATION_COLUMN_LABELS[col]}
                        <ArrowUpDown className="h-3 w-3 opacity-60" />
                      </span>
                    </th>
                  ))}
                  <th className="w-[295px] py-2.5 pl-3 text-right font-semibold">
                    Accesos y Acciones
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {summaries
                  .slice(
                    (Math.min(Math.max(1, instPage), Math.max(1, Math.ceil(summaries.length / instPageSize))) - 1) * instPageSize,
                    Math.min(Math.max(1, instPage), Math.max(1, Math.ceil(summaries.length / instPageSize))) * instPageSize
                  )
                  .map((item) => {
                  const inst = item.installation;
                  return (
                    <tr
                      key={inst.id}
                      className="align-middle transition hover:bg-slate-50/80 dark:hover:bg-slate-900/40"
                    >
                      {activeColumns.map((col) => (
                        <td key={col} className="px-3 py-3.5 first:pl-0">
                          {renderDataCell(col, item)}
                        </td>
                      ))}

                      {/* Columna derecha compacta y alineada SIN huecos en blanco cuando no es parque eólico */}
                      <td className="w-[295px] py-3.5 pl-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {inst.type === 'wind' && (
                            <Link
                              to={`/aerogeneradores?installationId=${inst.id}`}
                              title="Abrir aerogeneradores de este parque"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                            >
                              {renderIconBySpec('wind_turbine', 'h-4 w-4')}
                            </Link>
                          )}

                          <Link
                            to={`/esquemas?installationId=${inst.id}`}
                            title="Abrir esquema de red"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                          >
                            <Network className="h-4 w-4" />
                          </Link>

                          <Link
                            to={`/inventario?installationId=${inst.id}`}
                            title="Abrir inventario de red de esta planta"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-500/40 bg-sky-500/10 text-sky-700 hover:bg-sky-500/20 dark:text-sky-300"
                          >
                            <Server className="h-4 w-4" />
                          </Link>

                          <Link
                            to={`/exportaciones?installationId=${inst.id}`}
                            title="Exportación Documental (Excel, PDF y Paquete ZIP)"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-teal-500/40 bg-teal-500/10 text-teal-700 hover:bg-teal-500/20 dark:text-teal-300"
                          >
                            <Archive className="h-4 w-4" />
                          </Link>

                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => openEditModal(inst)}
                            title="Editar ficha de la instalación"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 text-slate-700 disabled:opacity-40 dark:border-[#2a3a4e] dark:text-slate-300"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => setDeleteTarget(inst)}
                            title="Eliminar instalación"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-500/30 text-red-600 hover:bg-red-500/10 disabled:opacity-40 dark:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <TablePaginationBar
            totalItems={summaries.length}
            page={instPage}
            pageSize={instPageSize}
            itemNoun="instalaciones"
            onPageChange={setInstPage}
            onPageSizeChange={setInstPageSize}
          />
          </div>
        )}
      </section>

      {/* MODAL ALTA / EDICIÓN DE INSTALACIÓN */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-[#223042]">
              <div className="flex items-center gap-2.5">
                <InstallationTypeBadge
                  type={type}
                  typeColors={settings?.installationTypeColors}
                />
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {editingInstallation
                    ? `Editar instalación — ${editingInstallation.name}`
                    : 'Nueva instalación'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Nombre de la instalación / parque *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ej. PE Saso Plano / PFV Aljarafe / SET Promotores"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Código / Siglas
                  </label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Ej. ESP / ALJ"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Tipología *
                  </label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as InstallationType)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  >
                    {INSTALLATION_TYPES.map((t) => (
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
                    value={nominalPowerMw}
                    onChange={(e) => setNominalPowerMw(e.target.value)}
                    placeholder="Ej. 50"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  />
                </div>

                {type !== 'substation' && (
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300">
                      Potencia Liberada (MW)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={releasedPowerMw}
                      onChange={(e) => setReleasedPowerMw(e.target.value)}
                      placeholder="Ej. 48.5"
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                    />
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Ubicación / Provincia (autocompletado España)
                  </label>
                  <SpainLocationAutocomplete
                    value={location}
                    onChange={setLocation}
                    disabled={readOnly || submitting}
                    placeholder="Escribe municipio o provincia (ej. Almudévar, Zaragoza, Cádiz…)"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Estado
                  </label>
                  <select
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as ValidationStatus)
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  >
                    {VALIDATION_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {VALIDATION_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {duplicateInstallationWarning && (
                <div className="rounded-xl border border-amber-500/50 bg-amber-500/15 px-3.5 py-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                  Aviso: Ya existe en la base de datos una instalación con ese nombre o código («{duplicateInstallationWarning.name}»).
                </div>
              )}

              {/* Bloque de Subestación SET (parques que evacúan en ella) vs Planta Renovable (SET donde evacúa) */}
              <div className="rounded-xl border border-purple-500/30 bg-purple-500/[0.04] dark:bg-[#182230] p-3.5">
                {type === 'substation' ? (
                  <div className="space-y-3">
                    <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-slate-900 dark:text-white">
                      <input
                        type="checkbox"
                        checked={isHeaderSubstation}
                        onChange={(e) => {
                          const nextVal = e.target.checked;
                          setIsHeaderSubstation(nextVal);
                          if (nextVal) {
                            setEvacuatingParkIds([]);
                            setSetParksDropdownOpen(false);
                          }
                        }}
                        className="h-4 w-4 rounded text-purple-600"
                      />
                      <span>Es una Subestación (SET) de Cabecera</span>
                    </label>

                    {!isHeaderSubstation && (
                      <div className="relative">
                        <span className="block font-semibold text-slate-700 dark:text-slate-300">
                          Parques que evacúan en esta SET:
                        </span>
                        {nonSubstationParks.length === 0 ? (
                          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            Aún no hay parques creados; podrás asociarlos aquí o desde la ficha de cada parque.
                          </p>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setSetParksDropdownOpen((prev) => !prev)
                              }
                              className="mt-1.5 flex w-full items-center justify-between rounded-xl border border-slate-300 bg-white px-3 py-2 text-left text-xs font-semibold text-slate-800 shadow-sm hover:border-purple-500 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-100"
                            >
                              <span className="truncate">
                                {evacuatingParkIds.length === 0
                                  ? '— Desplegar para elegir parques que evacúan en esta SET —'
                                  : `${evacuatingParkIds.length} parque(s) seleccionado(s)`}
                              </span>
                              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                            </button>

                            {setParksDropdownOpen && (
                              <div className="mt-1 max-h-48 w-full overflow-y-auto rounded-xl border border-purple-500/40 bg-white p-1.5 shadow-xl dark:bg-[#182230]">
                                {nonSubstationParks.map((pk) => {
                                  const checked = evacuatingParkIds.includes(
                                    pk.id
                                  );
                                  return (
                                    <label
                                      key={pk.id}
                                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs hover:bg-purple-500/10"
                                    >
                                      <div className="flex min-w-0 items-center gap-2">
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() =>
                                            setEvacuatingParkIds((prev) =>
                                              prev.includes(pk.id)
                                                ? prev.filter(
                                                    (id) => id !== pk.id
                                                  )
                                                : [...prev, pk.id]
                                            )
                                          }
                                          className="h-3.5 w-3.5 rounded text-purple-600"
                                        />
                                        <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                                          {pk.name}
                                        </span>
                                      </div>
                                      <span className="shrink-0 text-[10px] text-slate-400">
                                        {INSTALLATION_TYPE_LABELS[pk.type]}
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}

                            {evacuatingParkIds.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {evacuatingParkIds.map((pid) => {
                                  const found = nonSubstationParks.find(
                                    (p) => p.id === pid
                                  );
                                  if (!found) return null;
                                  return (
                                    <span
                                      key={pid}
                                      className="inline-flex items-center gap-1 rounded-lg bg-purple-500/15 px-2 py-0.5 text-[11px] font-bold text-purple-800 dark:text-purple-200"
                                    >
                                      <span>{found.name}</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEvacuatingParkIds((prev) =>
                                            prev.filter((id) => id !== pid)
                                          )
                                        }
                                        className="rounded p-0.5 hover:bg-purple-500/25"
                                      >
                                        <X className="h-2.5 w-2.5" />
                                      </button>
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300">
                        SET asociada donde evacúa (registrada en la app)
                      </label>
                      <select
                        value={evacuationSubstationId}
                        onChange={(e) =>
                          setEvacuationSubstationId(e.target.value)
                        }
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      >
                        <option value="">Ninguna / Indicar nombre manual</option>
                        {[...substationCandidates]
                          .sort((a, b) =>
                            a.name.localeCompare(b.name, 'es', { numeric: true })
                          )
                          .map((sub) => (
                          <option key={sub.id} value={sub.id}>
                            {sub.name}{' '}
                            {sub.isHeaderSubstation ? '(SET Cabecera)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300">
                        O nombre libre de la SET de evacuación
                      </label>
                      <input
                        type="text"
                        disabled={Boolean(evacuationSubstationId)}
                        value={evacuationSubstationName}
                        onChange={(e) =>
                          setEvacuationSubstationName(e.target.value)
                        }
                        placeholder="Ej. SET Colectora 220kV"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs disabled:opacity-50 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Bloque específico para PLANTA FOTOVOLTAICA (CTs -> Inversores -> StringBox -> Trackers -> Paneles) */}
              {type === 'pv' && (
                <div className="space-y-3 rounded-2xl border border-amber-500/35 bg-amber-500/[0.05] dark:bg-[#182230] p-4">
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
                        min="0"
                        value={pvCtCount}
                        onChange={(e) => setPvCtCount(e.target.value)}
                        placeholder="Ej. 8"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Nº Inversores
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={pvInvertersCount}
                        onChange={(e) => setPvInvertersCount(e.target.value)}
                        placeholder="Ej. 16"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Nº StringBox
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={pvStringBoxesCount}
                        onChange={(e) => setPvStringBoxesCount(e.target.value)}
                        placeholder="Ej. 64"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Nº Trackers
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={pvTrackersCount}
                        onChange={(e) => setPvTrackersCount(e.target.value)}
                        placeholder="Ej. 420"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Paneles solares
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={pvSolarPanelsCount}
                        onChange={(e) => setPvSolarPanelsCount(e.target.value)}
                        placeholder="Ej. 24000"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Bloque específico para PARQUES EÓLICOS */}
              {type === 'wind' && (
                <div className="space-y-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.04] dark:bg-[#182230] p-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label className="block font-bold text-slate-900 dark:text-white">
                        Número de aerogeneradores
                      </label>
                      {/* Desplegable limpio SÓLO con el número (sin repetir la palabra "aerogeneradores") */}
                      <select
                        value={turbineCount}
                        onChange={(e) => setTurbineCount(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      >
                        <option value="">—</option>
                        {turbineCountOptions.map((n) => (
                          <option key={n} value={String(n)}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block font-bold text-slate-900 dark:text-white">
                        Tecnólogos de máquinas del parque (puedes elegir varios)
                      </label>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {availableWindTechOptions.map((wt) => {
                          const active = selectedTechnologists.includes(wt);
                          return (
                            <button
                              key={wt}
                              type="button"
                              onClick={() => toggleTechnologist(wt)}
                              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                                active
                                  ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                                  : 'border-slate-300 bg-white text-slate-700 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300'
                              }`}
                            >
                              {wt}
                            </button>
                          );
                        })}
                      </div>

                      {/* Tecnólogos añadidos manualmente por el usuario mostrados debajo con botón para marcar/desmarcar y PAPELERA para eliminar */}
                      {allCustomTechsForModal.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2 dark:border-[#223042]">
                          <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            Añadidos manualmente:
                          </span>
                          {allCustomTechsForModal.map((ct) => {
                            const active = selectedTechnologists.includes(ct);
                            return (
                              <span
                                key={ct}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${
                                  active
                                    ? 'border-emerald-500 bg-emerald-500/20 text-emerald-900 dark:text-emerald-200'
                                    : 'border-slate-300 bg-white text-slate-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => toggleTechnologist(ct)}
                                >
                                  {ct}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteCustomTech(ct)}
                                  title={`Eliminar tecnólogo manual «${ct}»`}
                                  className="ml-0.5 rounded p-0.5 text-red-500 hover:bg-red-500/15"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}

                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          value={customTechInput}
                          onChange={(e) => setCustomTechInput(e.target.value)}
                          placeholder="Escribir otro tecnólogo manual…"
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddCustomTech()}
                          className="rounded-lg bg-slate-200 px-3 py-1 font-semibold text-slate-800 dark:bg-[#212e40] dark:text-slate-200"
                        >
                          Añadir
                        </button>
                      </div>

                      {/* Si el parque tiene 2 o más tecnólogos seleccionados, permitir asignar qué aeros pertenecen a cada uno */}
                      {selectedTechnologists.length > 1 && (
                        <div className="mt-3 space-y-2 rounded-xl border border-emerald-500/35 bg-white p-3 dark:bg-[#182230]">
                          <span className="block text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                            Reparto de aerogeneradores por tecnólogo:
                          </span>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {selectedTechnologists.map((tName) => (
                              <div
                                key={tName}
                                className="rounded-lg border border-slate-200 bg-slate-50 p-2 dark:border-[#223042] dark:bg-[#182230]"
                              >
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    {tName}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setChecklistTarget(`tech:${tName}`)
                                    }
                                    className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2 py-0.5 text-[10px] font-bold text-slate-950 hover:bg-emerald-400"
                                  >
                                    <ListChecks className="h-3 w-3" />
                                    <span>Asignar aeros…</span>
                                  </button>
                                </div>
                                <p className="mt-1 font-mono text-[10px] text-slate-600 dark:text-slate-400">
                                  {turbineTechAssignments[tName] ||
                                    'Sin aeros asignados aún'}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Avifauna con ventana emergente de checks y bloqueo cruzado Auto <-> Manual */}
                  <div className="rounded-xl border border-slate-200 bg-white/80 p-3.5 dark:border-[#223042] dark:bg-[#182230]">
                    <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-slate-900 dark:text-white">
                      <input
                        type="checkbox"
                        checked={avifaunaEnabled}
                        onChange={(e) => setAvifaunaEnabled(e.target.checked)}
                        className="h-4 w-4 rounded text-emerald-500"
                      />
                      {renderIconBySpec('bird_avifauna', 'h-4 w-4 text-sky-500')}
                      <span>Avifauna</span>
                    </label>

                    {avifaunaEnabled && (
                      <div className="mt-3 space-y-2.5 pl-6">
                        <div className="flex flex-wrap gap-4">
                          <label className="inline-flex items-center gap-1.5">
                            <input
                              type="radio"
                              checked={avifaunaScope === 'specific'}
                              onChange={() => setAvifaunaScope('specific')}
                            />
                            <span>Seleccionar aeros específicos (Auto / Manual)</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5">
                            <input
                              type="radio"
                              checked={avifaunaScope === 'all_auto'}
                              onChange={() => setAvifaunaScope('all_auto')}
                            />
                            <span>Todos en Automático</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5">
                            <input
                              type="radio"
                              checked={avifaunaScope === 'all_manual'}
                              onChange={() => setAvifaunaScope('all_manual')}
                            />
                            <span>Todos en Manual</span>
                          </label>
                        </div>

                        {avifaunaScope === 'specific' && (
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.05] dark:bg-[#182230] p-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                                  Avifauna AUTOMÁTICA
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setChecklistTarget('avifauna_auto')
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
                                >
                                  <ListChecks className="h-3.5 w-3.5" />
                                  <span>Elegir aeros…</span>
                                </button>
                              </div>
                              <p className="mt-1.5 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                                {avifaunaAutoList || 'Ningún aero seleccionado'}
                              </p>
                            </div>

                            <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.05] dark:bg-[#182230] p-2.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                                  Avifauna MANUAL
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setChecklistTarget('avifauna_manual')
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400"
                                >
                                  <ListChecks className="h-3.5 w-3.5" />
                                  <span>Elegir aeros…</span>
                                </button>
                              </div>
                              <p className="mt-1.5 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                                {avifaunaManualList || 'Ningún aero seleccionado'}
                              </p>
                            </div>
                          </div>
                        )}

                        {/* Tecnólogo de Avifauna cuando hay aeros en Automático */}
                        {(avifaunaScope === 'all_auto' ||
                          (avifaunaScope === 'specific' &&
                            avifaunaAutoList.trim().length > 0)) && (
                          <div className="pt-1">
                            <label className="block text-[11px] font-bold text-sky-800 dark:text-sky-300">
                              Tecnólogo del sistema de Avifauna Automática
                            </label>
                            <select
                              value={avifaunaAutoTech}
                              onChange={(e) =>
                                setAvifaunaAutoTech(e.target.value)
                              }
                              className="mt-1 w-full max-w-xs rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                            >
                              <option value="">— Seleccionar tecnólogo Avifauna —</option>
                              {[...availableFaunaTechOptions]
                              .sort((a, b) => a.localeCompare(b, 'es'))
                              .map((ft) => (
                                <option key={ft} value={ft}>
                                  {ft}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Quirópteros con ventana emergente de checks */}
                  <div className="rounded-xl border border-slate-200 bg-white/80 p-3.5 dark:border-[#223042] dark:bg-[#182230]">
                    <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-slate-900 dark:text-white">
                      <input
                        type="checkbox"
                        checked={chiropteraEnabled}
                        onChange={(e) => setChiropteraEnabled(e.target.checked)}
                        className="h-4 w-4 rounded text-emerald-500"
                      />
                      {renderIconBySpec('bat_chiroptera', 'h-4 w-4 text-purple-500')}
                      <span>Quirópteros</span>
                    </label>

                    {chiropteraEnabled && (
                      <div className="mt-2.5 space-y-2 pl-6">
                        <div className="flex flex-wrap gap-4">
                          <label className="inline-flex items-center gap-1.5">
                            <input
                              type="radio"
                              checked={chiropteraAll}
                              onChange={() => setChiropteraAll(true)}
                            />
                            <span>En todos los aerogeneradores del parque</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5">
                            <input
                              type="radio"
                              checked={!chiropteraAll}
                              onChange={() => setChiropteraAll(false)}
                            />
                            <span>Seleccionar aerogeneradores específicos</span>
                          </label>
                        </div>
                        {!chiropteraAll && (
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-purple-500/30 bg-purple-500/[0.05] dark:bg-[#182230] p-2.5">
                            <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                              {chiropteraAutoList || 'Ningún aero seleccionado'}
                            </span>
                            <button
                              type="button"
                              onClick={() => setChecklistTarget('chiroptera')}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-purple-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-purple-500"
                            >
                              <ListChecks className="h-3.5 w-3.5" />
                              <span>Elegir aeros…</span>
                            </button>
                          </div>
                        )}

                        <div className="pt-1">
                          <label className="block text-[11px] font-bold text-purple-800 dark:text-purple-300">
                            Tecnólogo independiente de Quirópteros
                          </label>
                          <select
                            value={chiropteraTech}
                            onChange={(e) => setChiropteraTech(e.target.value)}
                            className="mt-1 w-full max-w-xs rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                          >
                            <option value="">— Seleccionar tecnólogo Quirópteros —</option>
                            {[...availableChiropteraTechOptions]
                              .sort((a, b) => a.localeCompare(b, 'es'))
                              .map((ft) => (
                              <option key={ft} value={ft}>
                                {ft}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <CustomFieldsEditor
                rows={customRows}
                onChange={setCustomRows}
                disabled={readOnly || submitting}
              />

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Observaciones / Notas técnicas
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
              </div>

              {formError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-700 dark:text-red-300">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-3 border-t border-slate-200 pt-4 dark:border-[#223042]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={readOnly || submitting}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  {editingInstallation ? 'Guardar cambios' : 'Crear instalación'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Ventana emergente de checks para elegir aeros de Avifauna Auto / Manual / Quirópteros / Tecnólogo */}
      <TurbineChecklistPickerModal
        open={checklistTarget !== null}
        title={
          checklistTarget === 'avifauna_auto'
            ? 'Seleccionar aerogeneradores con Avifauna AUTOMÁTICA'
            : checklistTarget === 'avifauna_manual'
              ? 'Seleccionar aerogeneradores con Avifauna MANUAL'
              : checklistTarget?.startsWith('tech:')
                ? `Asignar aerogeneradores al tecnólogo «${checklistTarget.slice(5)}»`
                : 'Seleccionar aerogeneradores con Quirópteros'
        }
        subtitle={
          checklistTarget === 'avifauna_auto'
            ? 'Los aeros ya marcados en Avifauna Manual aparecen bloqueados para evitar duplicidad.'
            : checklistTarget === 'avifauna_manual'
              ? 'Los aeros ya marcados en Avifauna Automática aparecen bloqueados para evitar duplicidad.'
              : checklistTarget?.startsWith('tech:')
                ? 'Los aeros ya asignados a otro tecnólogo del parque aparecen bloqueados con candado.'
                : 'Marca los aerogeneradores equipados con sistema de Quirópteros.'
        }
        totalTurbineCount={Number(turbineCount) || 25}
        existingTurbineCodes={editingParkTurbines}
        selectedListString={
          checklistTarget === 'avifauna_auto'
            ? avifaunaAutoList
            : checklistTarget === 'avifauna_manual'
              ? avifaunaManualList
              : checklistTarget?.startsWith('tech:')
                ? turbineTechAssignments[checklistTarget.slice(5)] ?? ''
                : chiropteraAutoList
        }
        lockedListString={
          checklistTarget === 'avifauna_auto'
            ? avifaunaManualList
            : checklistTarget === 'avifauna_manual'
              ? avifaunaAutoList
              : checklistTarget?.startsWith('tech:')
                ? Object.entries(turbineTechAssignments)
                    .filter(
                      ([k]) =>
                        k !== checklistTarget.slice(5) &&
                        selectedTechnologists.includes(k)
                    )
                    .map(([, v]) => v)
                    .filter(Boolean)
                    .join(', ')
                : ''
        }
        lockedReasonLabel={
          checklistTarget === 'avifauna_auto'
            ? 'Avifauna Manual'
            : checklistTarget === 'avifauna_manual'
              ? 'Avifauna Automática'
              : 'otro tecnólogo'
        }
        onAccept={(nextStr) => {
          if (checklistTarget === 'avifauna_auto') setAvifaunaAutoList(nextStr);
          else if (checklistTarget === 'avifauna_manual') {
            setAvifaunaManualList(nextStr);
          } else if (checklistTarget?.startsWith('tech:')) {
            const tKey = checklistTarget.slice(5);
            setTurbineTechAssignments((prev) => ({ ...prev, [tKey]: nextStr }));
          } else if (checklistTarget === 'chiroptera') {
            setChiropteraAutoList(nextStr);
          }
        }}
        onClose={() => setChecklistTarget(null)}
      />

      {/* Ventana emergente de resumen rápido al pulsar el botón de Avifauna o Quirópteros en la tabla de Instalaciones */}
      {faunaSummaryPopup && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-[#223042]">
              <div className="flex items-center gap-2.5">
                <span
                  className={`rounded-xl p-2 ${
                    faunaSummaryPopup.kind === 'avifauna'
                      ? 'bg-sky-500/15 text-sky-500'
                      : 'bg-purple-500/15 text-purple-500'
                  }`}
                >
                  {renderIconBySpec(
                    faunaSummaryPopup.kind === 'avifauna'
                      ? 'bird_avifauna'
                      : 'bat_chiroptera',
                    'h-5 w-5'
                  )}
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {faunaSummaryPopup.kind === 'avifauna'
                      ? 'Resumen de Sistema de Avifauna'
                      : 'Resumen de Sistema de Quirópteros'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {faunaSummaryPopup.installation.name} ·{' '}
                    {faunaSummaryPopup.installation.turbineCount ??
                      faunaPopupTurbines.length}{' '}
                    aerogeneradores en el parque
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFaunaSummaryPopup(null)}
                className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {faunaSummaryPopup.kind === 'avifauna' ? (
              <div className="mt-4 space-y-3 text-xs">
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/[0.06] dark:bg-[#182230] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sky-800 dark:text-sky-300">
                      Avifauna Automática
                    </span>
                    <span className="rounded bg-sky-500/20 px-2 py-0.5 font-semibold text-sky-800 dark:text-sky-200">
                      Tecnólogo:{' '}
                      {faunaSummaryPopup.installation.avifaunaConfig
                        ?.autoTechnologist ||
                        faunaPopupTurbines.find(
                          (t) => t.avifaunaMode === 'auto' && t.avifaunaTechnologist
                        )?.avifaunaTechnologist ||
                        'No especificado'}
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-slate-700 dark:text-slate-200">
                    {faunaSummaryPopup.installation.avifaunaConfig
                      ?.allTurbinesAuto
                      ? 'Todos los aerogeneradores del parque (Automático)'
                      : faunaSummaryPopup.installation.avifaunaConfig
                          ?.autoTurbinesList ||
                        faunaPopupTurbines
                          .filter((t) => t.avifaunaMode === 'auto')
                          .map((t) => t.turbineNumber)
                          .join(', ') ||
                        'Ningún aerogenerador en modo automático'}
                  </p>
                </div>

                <div className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] dark:bg-[#182230] p-3.5">
                  <span className="block font-bold text-amber-800 dark:text-amber-300">
                    Avifauna Manual
                  </span>
                  <p className="mt-1.5 font-mono text-slate-700 dark:text-slate-200">
                    {faunaSummaryPopup.installation.avifaunaConfig
                      ?.allTurbinesManual
                      ? 'Todos los aerogeneradores del parque (Manual)'
                      : faunaSummaryPopup.installation.avifaunaConfig
                          ?.manualTurbinesList ||
                        faunaPopupTurbines
                          .filter((t) => t.avifaunaMode === 'manual')
                          .map((t) => t.turbineNumber)
                          .join(', ') ||
                        'Ningún aerogenerador en modo manual'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-3 text-xs">
                <div className="rounded-xl border border-purple-500/30 bg-purple-500/[0.06] dark:bg-[#182230] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-purple-800 dark:text-purple-300">
                      Detección de Quirópteros Activa
                    </span>
                    <span className="rounded bg-purple-500/20 px-2 py-0.5 font-semibold text-purple-800 dark:text-purple-200">
                      Tecnólogo:{' '}
                      {faunaSummaryPopup.installation.chiropteraConfig
                        ?.technologist ||
                        faunaPopupTurbines.find(
                          (t) => t.hasChiroptera && t.chiropteraTechnologist
                        )?.chiropteraTechnologist ||
                        'No especificado'}
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-slate-700 dark:text-slate-200">
                    {faunaSummaryPopup.installation.chiropteraConfig
                      ?.allTurbinesAuto
                      ? 'Todos los aerogeneradores del parque'
                      : faunaSummaryPopup.installation.chiropteraConfig
                          ?.autoTurbinesList ||
                        faunaPopupTurbines
                          .filter((t) => t.hasChiroptera)
                          .map((t) => t.turbineNumber)
                          .join(', ') ||
                        'Ningún aerogenerador registrado'}
                  </p>
                </div>
              </div>
            )}

            <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-3 text-xs dark:border-[#223042]">
              <Link
                to={`/aerogeneradores?installationId=${faunaSummaryPopup.installation.id}`}
                onClick={() => setFaunaSummaryPopup(null)}
                className="font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
              >
                Abrir aerogeneradores del parque ↗
              </Link>
              <button
                type="button"
                onClick={() => setFaunaSummaryPopup(null)}
                className="rounded-xl bg-emerald-500 px-4 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      <InstallationOverviewModal
        open={overviewInstallation !== null}
        installation={overviewInstallation}
        allInstallations={allInstallations}
        readOnly={readOnly}
        onEditInstallation={(inst) => {
          setOverviewInstallation(null);
          openEditModal(inst);
        }}
        onClose={() => setOverviewInstallation(null)}
      />

      {/* Modal Exportación de Instalaciones con contexto automático */}
      {exportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-[#223042]">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Exportar Instalaciones ({summaries.length}) a Excel o PDF
              </h3>
              <button
                type="button"
                onClick={() => setExportModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 dark:text-slate-400"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="rounded-xl bg-slate-100/80 px-3 py-2 text-[11px] text-slate-600 dark:bg-[#182230] dark:text-slate-300">
                Ámbito que figurará en cabecera:{' '}
                <strong>{buildExportContextDescription()}</strong>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-3 dark:border-[#223042] dark:bg-[#182230]">
                {INST_EXPORT_COLUMNS.map((c) => (
                  <label key={c.id} className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedExportCols.includes(c.id)}
                      onChange={() => {
                        if (selectedExportCols.includes(c.id)) {
                          if (selectedExportCols.length > 1) {
                            setSelectedExportCols(
                              selectedExportCols.filter((x) => x !== c.id)
                            );
                          }
                        } else {
                          setSelectedExportCols([...selectedExportCols, c.id]);
                        }
                      }}
                    />
                    <span>{c.label}</span>
                  </label>
                ))}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setExportModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportTableToExcelWithContext({
                      filePrefix: 'PSPnet_Instalaciones',
                      sheetName: 'Instalaciones',
                      title: 'PSPnet Manager — Catálogo de Instalaciones Renovables',
                      contextSubtitle: buildExportContextDescription(),
                      columns: INST_EXPORT_COLUMNS.filter((c) =>
                        selectedExportCols.includes(c.id)
                      ),
                      rows: formatInstallationExportRows(summaries),
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportTableToPdfWithContext({
                      filePrefix: 'PSPnet_Instalaciones',
                      title: 'PSPnet Manager — Catálogo de Instalaciones Renovables',
                      contextSubtitle: buildExportContextDescription(),
                      columns: INST_EXPORT_COLUMNS.filter((c) =>
                        selectedExportCols.includes(c.id)
                      ),
                      rows: formatInstallationExportRows(summaries),
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-500"
                >
                  <FileText className="h-4 w-4" />
                  <span>Informe PDF</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        requireChallengeCode
        title="Eliminar instalación y su inventario"
        description={
          deleteTarget
            ? `¿Seguro que deseas eliminar «${deleteTarget.name}» junto con todos sus armarios, dispositivos, aerogeneradores, IPs y esquemas?`
            : ''
        }
        confirmLabel="Sí, eliminar instalación"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={confirmBulkDelete}
        requireChallengeCode
        title={`Eliminar ${selectedIds.size} instalaciones`}
        description={`Se eliminarán las ${selectedIds.size} instalaciones seleccionadas junto con todo su inventario.`}
        confirmLabel="Sí, eliminar seleccionadas"
        onConfirm={async () => {
          setConfirmBulkDelete(false);
          for (const id of selectedIds) {
            await installationRepository.deleteCascade(id);
          }
          setSelectedIds(new Set());
          setSelectionMode(false);
        }}
        onCancel={() => setConfirmBulkDelete(false)}
      />
    </div>
  );
};
