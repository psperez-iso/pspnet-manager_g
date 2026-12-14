import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDownAZ,
  ArrowUpDown,
  CheckSquare,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import {
  DEFAULT_AVIFAUNA_TECHNOLOGISTS,
  DEFAULT_CHIROPTERA_TECHNOLOGISTS,
  WIND_TECHNOLOGISTS,
} from '../../domain/models/catalogs';
import type { WindTurbine } from '../../domain/models/entities';
import { installationRepository } from '../../storage/repositories/installationRepository';
import {
  windTurbineRepository,
  type WindTurbineListItem,
} from '../../storage/repositories/windTurbineRepository';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { TablePaginationBar } from '../../components/ui/TablePaginationBar';
import { FloatingTopNotice } from '../../components/ui/FloatingTopNotice';
import { renderIconBySpec } from '../../components/ui/DeviceIconBadge';
import {
  exportTableToExcelWithContext,
  exportTableToPdfWithContext,
} from '../../utils/contextualReportExport';
import { useAppContext } from '../../app/AppContext';

type TurbineSortField =
  | 'installation'
  | 'number'
  | 'technologist'
  | 'model'
  | 'plc';
type SortDir = 'asc' | 'desc';

const TURBINE_EXPORT_COLS = [
  { id: 'installation', label: 'Parque eólico' },
  { id: 'turbineNumber', label: 'Nº Máquina' },
  { id: 'technologist', label: 'Tecnólogo Aero' },
  { id: 'model', label: 'Modelo' },
  { id: 'plcType', label: 'Tipo de PLC' },
  { id: 'swVersion', label: 'Versión SW' },
  { id: 'alarmsVersion', label: 'Versión Alarmas' },
  { id: 'avifauna', label: 'Avifauna / Quirópteros' },
  { id: 'aviTech', label: 'Tecnólogo Avifauna Auto' },
  { id: 'chiroTech', label: 'Tecnólogo Quirópteros' },
  { id: 'notes', label: 'Observaciones' },
];

export const WindTurbinesPage: React.FC = () => {
  const { readOnly, settings, updateVisualPreferences } = useAppContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const selectedInstallationId = searchParams.get('installationId') ?? 'all';
  const urlQueryParam = searchParams.get('q') ?? '';
  const [query, setQuery] = useState(urlQueryParam);
  useEffect(() => {
    if (urlQueryParam) setQuery(urlQueryParam);
  }, [urlQueryParam]);
  const [techFilter, setTechFilter] = useState('all');
  const [plcFilter, setPlcFilter] = useState('all');
  const [modelFilter, setModelFilter] = useState('all');
  const [swFilter, setSwFilter] = useState('all');
  const [alarmsFilter, setAlarmsFilter] = useState('all');
  const [avifaunaFilter, setAvifaunaFilter] = useState('all');
  const [chiropteraFilter, setChiropteraFilter] = useState('all');
  const [filterPickerOpen, setFilterPickerOpen] = useState(false);
  const [sortField, setSortField] = useState<TurbineSortField>('number');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Formulario alta / edición
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTurbine, setEditingTurbine] = useState<WindTurbine | null>(
    null
  );
  const [formInstId, setFormInstId] = useState('');
  const [formNumber, setFormNumber] = useState('');
  const [formTech, setFormTech] = useState('');
  const [formModel, setFormModel] = useState('');
  const [formPlc, setFormPlc] = useState('');
  const [formSw, setFormSw] = useState('');
  const [formAlarms, setFormAlarms] = useState('');
  const [formAvifauna, setFormAvifauna] = useState<'none' | 'auto' | 'manual'>(
    'none'
  );
  const [formChiroptera, setFormChiroptera] = useState(false);
  const [formAviTech, setFormAviTech] = useState('');
  const [formChiroTech, setFormChiroTech] = useState('');
  const [newFaunaTechInput, setNewFaunaTechInput] = useState('');
  const [formNotes, setFormNotes] = useState('');

  // Duplicación masiva
  const [dupTarget, setDupTarget] = useState<WindTurbine | null>(null);
  const [dupCount, setDupCount] = useState(1);
  const [dupAutoInc, setDupAutoInc] = useState(true);

  // Borrado (con código random tanto individual como múltiple) y Exportación
  const [deleteTarget, setDeleteTarget] = useState<WindTurbine | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportScope, setExportScope] = useState<'filtered' | 'all'>('filtered');
  const [exportCols, setExportCols] = useState<string[]>(
    TURBINE_EXPORT_COLS.slice(0, 9).map((c) => c.id)
  );

  const [tbPage, setTbPage] = useState<number>(1);
  const [tbPageSize, setTbPageSize] = useState<number>(100);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorFading, setErrorFading] = useState(false);

  useEffect(() => {
    if (!errorMsg) {
      setErrorFading(false);
      return;
    }
    setErrorFading(false);
    const fadeTimer = window.setTimeout(() => setErrorFading(true), 26_500);
    const clearTimer = window.setTimeout(() => {
      setErrorMsg(null);
      setErrorFading(false);
    }, 30_000);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(clearTimer);
    };
  }, [errorMsg]);

  const allInstallations = useLiveQuery(
    () => installationRepository.listAll(),
    [],
    []
  );
  const windInstallations = useMemo(
    () => allInstallations.filter((i) => i.type === 'wind'),
    [allInstallations]
  );
  const selectableInstallations =
    windInstallations.length > 0 ? windInstallations : allInstallations;

  const rawItems = useLiveQuery(
    () =>
      windTurbineRepository.search({
        installationId: selectedInstallationId,
        technologist: techFilter,
        plcType: plcFilter,
        query,
      }),
    [selectedInstallationId, techFilter, plcFilter, query],
    []
  );

  const distinctTechs = useLiveQuery(
    () => windTurbineRepository.listDistinctValues('technologist'),
    [],
    []
  );
  const distinctPlcs = useLiveQuery(
    () => windTurbineRepository.listDistinctValues('plcType'),
    [],
    []
  );

  // Lista combinada y editable de tecnólogos de dispositivos de Avifauna / Quirópteros
  const availableFaunaTechnologists = useMemo(() => {
    const removedSet = new Set(settings?.removedDefaultFaunaTechnologists ?? []);
    const defaults = DEFAULT_AVIFAUNA_TECHNOLOGISTS.filter(
      (t) => !removedSet.has(t)
    );
    const customs = settings?.customFaunaTechnologists ?? [];
    return Array.from(new Set([...defaults, ...customs])).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  }, [
    settings?.customFaunaTechnologists,
    settings?.removedDefaultFaunaTechnologists,
  ]);

  const handleAddFaunaTech = async () => {
    const clean = newFaunaTechInput.trim();
    if (!clean) return;
    if (formAvifauna === 'auto' && !formAviTech) setFormAviTech(clean);
    else if (formChiroptera && !formChiroTech) setFormChiroTech(clean);
    const curCustom = settings?.customFaunaTechnologists ?? [];
    const curRemoved = settings?.removedDefaultFaunaTechnologists ?? [];
    await updateVisualPreferences({
      customFaunaTechnologists: curCustom.includes(clean)
        ? curCustom
        : [...curCustom, clean],
      removedDefaultFaunaTechnologists: curRemoved.filter((r) => r !== clean),
    });
    setNewFaunaTechInput('');
  };

  const handleRemoveFaunaTech = async (techToRemove: string) => {
    if (formAviTech === techToRemove) setFormAviTech('');
    if (formChiroTech === techToRemove) setFormChiroTech('');
    const isDefault = (
      DEFAULT_AVIFAUNA_TECHNOLOGISTS as readonly string[]
    ).includes(techToRemove);
    const curCustom = settings?.customFaunaTechnologists ?? [];
    const curRemoved = settings?.removedDefaultFaunaTechnologists ?? [];

    await updateVisualPreferences({
      customFaunaTechnologists: curCustom.filter((t) => t !== techToRemove),
      removedDefaultFaunaTechnologists:
        isDefault && !curRemoved.includes(techToRemove)
          ? [...curRemoved, techToRemove]
          : curRemoved,
    });
  };

  const availableChiropteraTechnologists = useMemo(() => {
    const removedSet = new Set(
      settings?.removedDefaultChiropteraTechnologists ?? []
    );
    const defaults = DEFAULT_CHIROPTERA_TECHNOLOGISTS.filter(
      (t) => !removedSet.has(t)
    );
    const customs =
      settings?.customChiropteraTechnologists ??
      settings?.customFaunaTechnologists ??
      [];
    return Array.from(new Set([...defaults, ...customs])).sort((a, b) =>
      a.localeCompare(b, 'es', { sensitivity: 'base' })
    );
  }, [
    settings?.customChiropteraTechnologists,
    settings?.customFaunaTechnologists,
    settings?.removedDefaultChiropteraTechnologists,
  ]);

  const allKnownWindTechs = useMemo(() => {
    const removedSet = new Set(settings?.removedDefaultWindTechnologists ?? []);
    const base = WIND_TECHNOLOGISTS.filter((t) => !removedSet.has(t));
    return Array.from(
      new Set([...base, ...(settings?.customWindTechnologists ?? [])])
    ).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
  }, [
    settings?.customWindTechnologists,
    settings?.removedDefaultWindTechnologists,
  ]);

  const ALL_TURBINE_FILTER_OPTIONS = [
    { id: 'park', label: 'Parque eólico' },
    { id: 'search', label: 'Búsqueda rápida' },
    { id: 'tech', label: 'Tecnólogo Aero' },
    { id: 'plc', label: 'Tipo de PLC' },
    { id: 'model', label: 'Modelo de máquina' },
    { id: 'sw', label: 'Versión SW' },
    { id: 'alarms', label: 'Versión Alarmas' },
    { id: 'avifauna', label: 'Avifauna (Auto/Manual)' },
    { id: 'chiroptera', label: 'Quirópteros' },
    { id: 'sort', label: 'Ordenación' },
  ] as const;

  const DEFAULT_TURBINE_FILTERS = ['park', 'search', 'tech', 'plc', 'sort'];
  const activeFilterIds =
    settings?.turbineVisibleFilters && settings.turbineVisibleFilters.length > 0
      ? settings.turbineVisibleFilters
      : DEFAULT_TURBINE_FILTERS;
  const activeFilterSet = new Set(activeFilterIds);

  const toggleTurbineFilterVisibility = (fId: string) => {
    const exists = activeFilterSet.has(fId);
    const next = exists
      ? activeFilterIds.filter((x) => x !== fId)
      : [...activeFilterIds, fId];
    if (next.length === 0) return;
    // Si oculta un filtro que estaba activo, limpiar su selección para no dejar filtros fantasma
    if (exists) {
      if (fId === 'tech') setTechFilter('all');
      if (fId === 'plc') setPlcFilter('all');
      if (fId === 'model') setModelFilter('all');
      if (fId === 'sw') setSwFilter('all');
      if (fId === 'alarms') setAlarmsFilter('all');
      if (fId === 'avifauna') setAvifaunaFilter('all');
      if (fId === 'chiroptera') setChiropteraFilter('all');
      if (fId === 'search') setQuery('');
    }
    void updateVisualPreferences({ turbineVisibleFilters: next });
  };

  const distinctModels = useMemo(
    () =>
      Array.from(
        new Set(rawItems.map((i) => i.turbine.model.trim()).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b, 'es', { numeric: true })),
    [rawItems]
  );

  const distinctSwVersions = useMemo(
    () =>
      Array.from(
        new Set(rawItems.map((i) => i.turbine.swVersion.trim()).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b, 'es', { numeric: true })),
    [rawItems]
  );

  const distinctAlarmsVersions = useMemo(
    () =>
      Array.from(
        new Set(
          rawItems.map((i) => i.turbine.alarmsVersion.trim()).filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, 'es', { numeric: true })),
    [rawItems]
  );

  const sortedItems = useMemo(() => {
    const arr = rawItems.filter(({ turbine }) => {
      if (modelFilter !== 'all' && turbine.model.trim() !== modelFilter) {
        return false;
      }
      if (swFilter !== 'all' && turbine.swVersion.trim() !== swFilter) {
        return false;
      }
      if (
        alarmsFilter !== 'all' &&
        turbine.alarmsVersion.trim() !== alarmsFilter
      ) {
        return false;
      }
      if (avifaunaFilter !== 'all') {
        const mode = turbine.avifaunaMode ?? 'none';
        if (avifaunaFilter === 'any' && mode === 'none') return false;
        if (avifaunaFilter !== 'any' && mode !== avifaunaFilter) return false;
      }
      if (chiropteraFilter !== 'all') {
        const has = Boolean(turbine.hasChiroptera);
        if (chiropteraFilter === 'yes' && !has) return false;
        if (chiropteraFilter === 'no' && has) return false;
      }
      return true;
    });
    arr.sort((a, b) => {
      let cmp = 0;
      if (sortField === 'installation') {
        cmp =
          a.installationName.localeCompare(b.installationName, 'es') ||
          a.turbine.turbineNumber.localeCompare(b.turbine.turbineNumber, 'es', {
            numeric: true,
          });
      } else if (sortField === 'number') {
        cmp = a.turbine.turbineNumber.localeCompare(
          b.turbine.turbineNumber,
          'es',
          { numeric: true }
        );
      } else if (sortField === 'technologist') {
        cmp = a.turbine.technologist.localeCompare(
          b.turbine.technologist,
          'es'
        );
      } else if (sortField === 'model') {
        cmp = a.turbine.model.localeCompare(b.turbine.model, 'es');
      } else {
        cmp = a.turbine.plcType.localeCompare(b.turbine.plcType, 'es');
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return arr;
  }, [alarmsFilter, avifaunaFilter, chiropteraFilter, modelFilter, rawItems, sortDir, sortField, swFilter]);

  const toggleSort = (f: TurbineSortField) => {
    if (sortField === f) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(f);
      setSortDir('asc');
    }
  };

  // Al abrir "Nuevo aerogenerador", el tecnólogo sale vacío y el Nº de máquina toma el PRIMER HUECO LIBRE sin duplicar (ej. AE05 si faltaba el 5, y luego AE11)
  const openCreateModal = async () => {
    setEditingTurbine(null);
    const initialInst =
      selectedInstallationId !== 'all'
        ? selectedInstallationId
        : selectableInstallations[0]?.id ?? '';
    const nextFreeCode =
      await windTurbineRepository.getNextFreeTurbineNumber(initialInst);
    setFormInstId(initialInst);
    setFormNumber(nextFreeCode);
    setFormTech('');
    setFormModel('');
    setFormPlc('');
    setFormSw('');
    setFormAlarms('');
    setFormAvifauna('none');
    setFormChiroptera(false);
    setFormAviTech('');
    setFormChiroTech('');
    setNewFaunaTechInput('');
    setFormNotes('');
    setErrorMsg(null);
    setModalOpen(true);
  };

  const openEditModal = (t: WindTurbine) => {
    setEditingTurbine(t);
    setFormInstId(t.installationId);
    setFormNumber(t.turbineNumber);
    setFormTech(t.technologist);
    setFormModel(t.model);
    setFormPlc(t.plcType);
    setFormSw(t.swVersion);
    setFormAlarms(t.alarmsVersion);
    setFormAvifauna(t.avifaunaMode ?? 'none');
    setFormChiroptera(Boolean(t.hasChiroptera));
    setFormAviTech(
      t.avifaunaTechnologist ??
        (t.avifaunaMode === 'auto' ? t.faunaTechnologist ?? '' : '')
    );
    setFormChiroTech(
      t.chiropteraTechnologist ??
        (t.hasChiroptera ? t.faunaTechnologist ?? '' : '')
    );
    setNewFaunaTechInput('');
    setFormNotes(t.notes);
    setErrorMsg(null);
    setModalOpen(true);
  };

  const handleSaveTurbine = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      if (editingTurbine) {
        await windTurbineRepository.update(editingTurbine.id, {
          installationId: formInstId,
          turbineNumber: formNumber,
          technologist: formTech,
          model: formModel,
          plcType: formPlc,
          swVersion: formSw,
          alarmsVersion: formAlarms,
          avifaunaMode: formAvifauna,
          hasChiroptera: formChiroptera,
          avifaunaTechnologist:
            formAvifauna === 'auto' ? formAviTech || undefined : undefined,
          chiropteraTechnologist: formChiroptera
            ? formChiroTech || undefined
            : undefined,
          notes: formNotes,
        });
        setFeedback(
          `Aerogenerador «${formNumber}» actualizado y sincronizado con el parque.`
        );
      } else {
        await windTurbineRepository.create({
          installationId: formInstId,
          turbineNumber: formNumber,
          technologist: formTech,
          model: formModel,
          plcType: formPlc,
          swVersion: formSw,
          alarmsVersion: formAlarms,
          avifaunaMode: formAvifauna,
          hasChiroptera: formChiroptera,
          avifaunaTechnologist:
            formAvifauna === 'auto' ? formAviTech || undefined : undefined,
          chiropteraTechnologist: formChiroptera
            ? formChiroTech || undefined
            : undefined,
          notes: formNotes,
        });
        setFeedback(
          `Aerogenerador «${formNumber}» registrado y sincronizado con la instalación.`
        );
      }
      setModalOpen(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo guardar la máquina.'
      );
    }
  };

  const handleConfirmDuplicate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dupTarget) return;
    try {
      const created = await windTurbineRepository.duplicateMany(
        dupTarget.id,
        dupCount,
        dupAutoInc
      );
      setDupTarget(null);
      setFeedback(
        `Generados ${created.length} aerogenerador(es) (${created[0].turbineNumber} … ${created[created.length - 1].turbineNumber}).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al duplicar máquinas.'
      );
    }
  };

  const buildExportContextSubtitle = (): string => {
    if (exportScope === 'all') {
      return 'Todas las instalaciones (inventario completo de aerogeneradores)';
    }
    const parts: string[] = [];
    if (selectedInstallationId === 'all') {
      parts.push('Instalación: Todos los parques');
    } else {
      const parkName =
        selectableInstallations.find((i) => i.id === selectedInstallationId)
          ?.name ?? 'Parque seleccionado';
      parts.push(`Instalación: ${parkName}`);
    }
    if (techFilter !== 'all') parts.push(`Tecnólogo: ${techFilter}`);
    if (plcFilter !== 'all') parts.push(`PLC: ${plcFilter}`);
    if (query.trim()) parts.push(`Búsqueda / Modelo: «${query.trim()}»`);
    return parts.join('  |  ');
  };

  const prepareExportData = async (): Promise<Array<Record<string, string>>> => {
    const source: WindTurbineListItem[] =
      exportScope === 'filtered'
        ? sortedItems
        : await windTurbineRepository.search({});

    return source.map(({ turbine: t, installationName }) => {
      const aviParts: string[] = [];
      if (t.avifaunaMode === 'auto') aviParts.push('Avifauna Auto');
      else if (t.avifaunaMode === 'manual') aviParts.push('Avifauna Manual');
      if (t.hasChiroptera) aviParts.push('Quirópteros');

      return {
        installation: installationName,
        turbineNumber: t.turbineNumber,
        technologist: t.technologist,
        model: t.model,
        plcType: t.plcType,
        swVersion: t.swVersion,
        alarmsVersion: t.alarmsVersion,
        avifauna: aviParts.join(' + '),
        aviTech:
          t.avifaunaTechnologist ??
          (t.avifaunaMode === 'auto' ? t.faunaTechnologist ?? '' : ''),
        chiroTech:
          t.chiropteraTechnologist ??
          (t.hasChiroptera ? t.faunaTechnologist ?? '' : ''),
        notes: t.notes,
      };
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
            {renderIconBySpec('wind_turbine', 'h-5 w-5')}
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Inventario de Aerogeneradores
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Sincronizado bidireccionalmente con Instalaciones, Avifauna y Quirópteros.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {selectableInstallations.length > 0 && (
            <div className="flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-50 p-1.5 dark:border-[#223042] dark:bg-[#182230]">
              <button
                type="button"
                disabled={readOnly}
                onClick={() => {
                  setSelectionMode((v) => {
                    if (v) setSelectedIds(new Set());
                    return !v;
                  });
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  selectionMode
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <CheckSquare className="h-3.5 w-3.5" />
                <span>{selectionMode ? 'Salir selección' : 'Seleccionar varios'}</span>
              </button>

              <button
                type="button"
                onClick={() => setExportOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-white dark:text-sky-300 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Exportar Excel / PDF</span>
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={readOnly || selectableInstallations.length === 0}
            onClick={() => void openCreateModal()}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 shadow-sm hover:bg-emerald-400 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>Nuevo aerogenerador</span>
          </button>
        </div>
      </div>

      {selectionMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-bold text-slate-900 dark:text-white">
              Seleccionados: {selectedIds.size} aerogenerador(es)
            </span>
            <button
              type="button"
              onClick={() => {
                const startIdx =
                  (Math.min(
                    Math.max(1, tbPage),
                    Math.max(1, Math.ceil(sortedItems.length / tbPageSize))
                  ) -
                    1) *
                  tbPageSize;
                const pageSlice = sortedItems.slice(
                  startIdx,
                  startIdx + tbPageSize
                );
                setSelectedIds((prev) => {
                  const next = new Set(prev);
                  for (const item of pageSlice) {
                    next.add(item.turbine.id);
                  }
                  return next;
                });
              }}
              className="font-semibold text-emerald-700 underline dark:text-emerald-300"
            >
              Marcar visibles
            </button>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-slate-600 underline dark:text-slate-300"
              >
                Desmarcar todos
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={selectedIds.size === 0 || readOnly}
            onClick={() => setConfirmBulkDelete(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-1.5 font-bold text-white hover:bg-red-500 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Eliminar seleccionados ({selectedIds.size})</span>
          </button>
        </div>
      )}

      {selectableInstallations.length === 0 && (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-[#223042] dark:bg-[#121a24]">
          <Wind className="mx-auto h-9 w-9 text-emerald-500" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
            Crea primero un Parque Eólico en la pestaña Instalaciones
          </h2>
          <Link
            to="/instalaciones"
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
          >
            <span>Ir a Instalaciones</span>
          </Link>
        </section>
      )}

      <FloatingTopNotice
        message={!modalOpen ? (errorMsg ?? feedback) : null}
        variant={errorMsg ? 'error' : 'success'}
        durationMs={30000}
        onClose={() => {
          if (errorMsg) setErrorMsg(null);
          else setFeedback(null);
        }}
      />

      {selectableInstallations.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#223042] dark:bg-[#121a24]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Filtros de búsqueda ({activeFilterIds.length} activos)
            </span>
            <button
              type="button"
              onClick={() => setFilterPickerOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-emerald-500 hover:bg-white dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-emerald-500" />
              <span>Seleccionar filtros…</span>
            </button>
          </div>

          {filterPickerOpen && (
            <div className="space-y-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/[0.04] dark:bg-[#182230] p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  Elige qué filtros desplegables aparecen en pantalla:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setModelFilter('all');
                    setSwFilter('all');
                    setAlarmsFilter('all');
                    setAvifaunaFilter('all');
                    setChiropteraFilter('all');
                    void updateVisualPreferences({
                      turbineVisibleFilters: DEFAULT_TURBINE_FILTERS,
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Restaurar filtros</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {ALL_TURBINE_FILTER_OPTIONS.map((opt) => {
                  const checked = activeFilterSet.has(opt.id);
                  return (
                    <label
                      key={opt.id}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold transition ${
                        checked
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200'
                          : 'border-slate-300 bg-white text-slate-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-400'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTurbineFilterVisibility(opt.id)}
                        className="h-3.5 w-3.5 rounded text-emerald-500"
                      />
                      <span>{opt.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {activeFilterSet.has('park') && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Parque eólico
                </label>
                <select
                  value={selectedInstallationId}
                  onChange={(e) => {
                    if (e.target.value === 'all') setSearchParams({});
                    else setSearchParams({ installationId: e.target.value });
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="all">Todos los parques</option>
                  {selectableInstallations.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeFilterSet.has('search') && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Búsqueda rápida
                </label>
                <div className="relative mt-1">
                  <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Máquina, modelo, PLC, SW, DTBird…"
                    className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-8 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  />
                </div>
              </div>
            )}

            {activeFilterSet.has('tech') && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Tecnólogo Aero
                </label>
                <select
                  value={techFilter}
                  onChange={(e) => setTechFilter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="all">Todos los tecnólogos</option>
                  {distinctTechs.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeFilterSet.has('plc') && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Tipo de PLC
                </label>
                <select
                  value={plcFilter}
                  onChange={(e) => setPlcFilter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="all">Todos los PLC</option>
                  {distinctPlcs.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeFilterSet.has('model') && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Modelo de máquina
                </label>
                <select
                  value={modelFilter}
                  onChange={(e) => setModelFilter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="all">Todos los modelos</option>
                  {distinctModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeFilterSet.has('sw') && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Versión SW
                </label>
                <select
                  value={swFilter}
                  onChange={(e) => setSwFilter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="all">Todas las versiones SW</option>
                  {distinctSwVersions.map((sw) => (
                    <option key={sw} value={sw}>
                      {sw}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeFilterSet.has('alarms') && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Versión Alarmas
                </label>
                <select
                  value={alarmsFilter}
                  onChange={(e) => setAlarmsFilter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="all">Todas las versiones Alarmas</option>
                  {distinctAlarmsVersions.map((al) => (
                    <option key={al} value={al}>
                      {al}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {activeFilterSet.has('avifauna') && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Avifauna
                </label>
                <select
                  value={avifaunaFilter}
                  onChange={(e) => setAvifaunaFilter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="all">Todos</option>
                  <option value="any">Con Avifauna (Auto o Manual)</option>
                  <option value="auto">Sólo Avifauna Automática</option>
                  <option value="manual">Sólo Avifauna Manual</option>
                  <option value="none">Sin Avifauna</option>
                </select>
              </div>
            )}

            {activeFilterSet.has('chiroptera') && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Quirópteros
                </label>
                <select
                  value={chiropteraFilter}
                  onChange={(e) => setChiropteraFilter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="all">Todos</option>
                  <option value="yes">Con Quirópteros</option>
                  <option value="no">Sin Quirópteros</option>
                </select>
              </div>
            )}

            {activeFilterSet.has('sort') && (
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
                        TurbineSortField,
                        SortDir,
                      ];
                      setSortField(f);
                      setSortDir(d);
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  >
                    <option value="number:asc">Nº Máquina (Asc)</option>
                    <option value="number:desc">Nº Máquina (Desc)</option>
                    <option value="installation:asc">Parque (A → Z)</option>
                    <option value="technologist:asc">Tecnólogo (A → Z)</option>
                    <option value="model:asc">Modelo (A → Z)</option>
                    <option value="plc:asc">PLC (A → Z)</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {selectableInstallations.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Aerogeneradores registrados ({sortedItems.length})
            </h2>
          </div>

          {sortedItems.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-400 dark:border-[#223042]">
              <div className="mx-auto flex justify-center">
                {renderIconBySpec('wind_turbine', 'h-8 w-8')}
              </div>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                No hay aerogeneradores registrados en esta vista todavía.
              </p>
            </div>
          ) : (
            <div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[940px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] tracking-wider text-slate-500 uppercase dark:border-[#223042] dark:text-slate-400">
                    <th
                      onClick={() => toggleSort('installation')}
                      className="cursor-pointer py-2.5 pr-3 font-semibold hover:text-emerald-500"
                    >
                      <span className="inline-flex items-center gap-1">
                        Parque <ArrowUpDown className="h-3 w-3 opacity-60" />
                      </span>
                    </th>
                    <th
                      onClick={() => toggleSort('number')}
                      className="cursor-pointer px-3 py-2.5 font-semibold hover:text-emerald-500"
                    >
                      <span className="inline-flex items-center gap-1">
                        Nº Máquina <ArrowUpDown className="h-3 w-3 opacity-60" />
                      </span>
                    </th>
                    <th
                      onClick={() => toggleSort('technologist')}
                      className="cursor-pointer px-3 py-2.5 font-semibold hover:text-emerald-500"
                    >
                      <span className="inline-flex items-center gap-1">
                        Tecnólogo <ArrowUpDown className="h-3 w-3 opacity-60" />
                      </span>
                    </th>
                    <th
                      onClick={() => toggleSort('model')}
                      className="cursor-pointer px-3 py-2.5 font-semibold hover:text-emerald-500"
                    >
                      Modelo
                    </th>
                    <th
                      onClick={() => toggleSort('plc')}
                      className="cursor-pointer px-3 py-2.5 font-semibold hover:text-emerald-500"
                    >
                      PLC
                    </th>
                    <th className="px-3 py-2.5 font-semibold">Versión SW</th>
                    <th className="px-3 py-2.5 font-semibold">Versión Alarmas</th>
                    <th className="px-3 py-2.5 font-semibold">
                      Avifauna / Quirópteros
                    </th>
                    <th className="py-2.5 pl-3 text-right font-semibold">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
                  {sortedItems.map(({ turbine: t, installationName }) => (
                    <tr
                      key={t.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-900/40"
                    >
                      <td className="py-3 pr-3 font-medium text-slate-800 dark:text-slate-200">
                        <div className="flex items-center gap-2">
                          {selectionMode && (
                            <input
                              type="checkbox"
                              checked={selectedIds.has(t.id)}
                              onChange={() => {
                                setSelectedIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(t.id)) next.delete(t.id);
                                  else next.add(t.id);
                                  return next;
                                });
                              }}
                              className="h-3.5 w-3.5 rounded text-emerald-500"
                            />
                          )}
                          <span className="text-emerald-500">
                            {renderIconBySpec('wind_turbine', 'h-3.5 w-3.5')}
                          </span>
                          <span>{installationName}</span>
                        </div>
                      </td>
                      <td className="px-3 py-3 font-mono font-bold text-emerald-700 dark:text-emerald-300">
                        {t.turbineNumber}
                      </td>
                      <td className="px-3 py-3 font-semibold text-slate-800 dark:text-slate-200">
                        {t.technologist || '—'}
                      </td>
                      <td className="px-3 py-3 text-slate-700 dark:text-slate-300">
                        {t.model || '—'}
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-700 dark:text-slate-300">
                        {t.plcType || '—'}
                      </td>
                      <td className="px-3 py-3 font-mono text-sky-700 dark:text-sky-300">
                        {t.swVersion || '—'}
                      </td>
                      <td className="px-3 py-3 font-mono text-amber-700 dark:text-amber-300">
                        {t.alarmsVersion || '—'}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          {t.avifaunaMode && t.avifaunaMode !== 'none' && (
                            <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                              {renderIconBySpec('bird_avifauna', 'h-3 w-3')}
                              <span>
                                Avifauna {t.avifaunaMode === 'auto' ? 'Auto' : 'Manual'}
                                {t.avifaunaMode === 'auto' &&
                                (t.avifaunaTechnologist || t.faunaTechnologist)
                                  ? ` · ${t.avifaunaTechnologist ?? t.faunaTechnologist}`
                                  : ''}
                              </span>
                            </span>
                          )}
                          {t.hasChiroptera && (
                            <span className="inline-flex items-center gap-1 rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                              {renderIconBySpec('bat_chiroptera', 'h-3 w-3')}
                              <span>
                                Quirópteros
                                {t.chiropteraTechnologist || t.faunaTechnologist
                                  ? ` · ${t.chiropteraTechnologist ?? t.faunaTechnologist}`
                                  : ''}
                              </span>
                            </span>
                          )}
                          {(!t.avifaunaMode || t.avifaunaMode === 'none') &&
                            !t.hasChiroptera && (
                              <span className="text-slate-400">—</span>
                            )}
                        </div>
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => openEditModal(t)}
                            title="Editar aerogenerador"
                            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => {
                              setDupTarget(t);
                              setDupCount(1);
                              setDupAutoInc(true);
                            }}
                            title="Duplicar uno o varios aerogeneradores"
                            className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => setDeleteTarget(t)}
                            title="Eliminar aerogenerador"
                            className="rounded-lg p-1.5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <TablePaginationBar
            totalItems={sortedItems.length}
            page={tbPage}
            pageSize={tbPageSize}
            itemNoun="aerogeneradores"
            onPageChange={setTbPage}
            onPageSizeChange={setTbPageSize}
          />
        </section>
      )}

      {/* Modal Crear / Editar Aerogenerador */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-[#223042]">
              <div className="flex items-center gap-2">
                <span className="text-emerald-500">
                  {renderIconBySpec('wind_turbine', 'h-5 w-5')}
                </span>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {editingTurbine
                    ? `Editar aerogenerador — ${editingTurbine.turbineNumber}`
                    : 'Nuevo aerogenerador'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveTurbine} className="mt-4 space-y-4 text-xs">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Parque donde se ubica *
                  </label>
                  <select
                    required
                    value={formInstId}
                    onChange={async (e) => {
                      const nextId = e.target.value;
                      setFormInstId(nextId);
                      if (!editingTurbine) {
                        const nextFree =
                          await windTurbineRepository.getNextFreeTurbineNumber(
                            nextId
                          );
                        setFormNumber(nextFree);
                      }
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  >
                    {selectableInstallations.map((inst) => (
                      <option key={inst.id} value={inst.id}>
                        {inst.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Número / Código de máquina *
                  </label>
                  <input
                    type="text"
                    required
                    value={formNumber}
                    onChange={(e) => setFormNumber(e.target.value)}
                    placeholder="Ej. AE01, WTG-05…"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Tecnólogo de la máquina
                  </label>
                  <select
                    value={formTech}
                    onChange={(e) => setFormTech(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  >
                    <option value="">— Seleccionar tecnólogo —</option>
                    {allKnownWindTechs.map((wt) => (
                      <option key={wt} value={wt}>
                        {wt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Modelo de máquina
                  </label>
                  <input
                    type="text"
                    value={formModel}
                    onChange={(e) => setFormModel(e.target.value)}
                    placeholder="Ej. G87-2.0MW, V90, AW3000…"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Tipo de PLC
                  </label>
                  <input
                    type="text"
                    value={formPlc}
                    onChange={(e) => setFormPlc(e.target.value)}
                    placeholder="Ej. Bachmann M1, Beckhoff, Siemens S7…"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Versión de SW
                  </label>
                  <input
                    type="text"
                    value={formSw}
                    onChange={(e) => setFormSw(e.target.value)}
                    placeholder="Ej. v4.12.3"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Versión de Alarmas
                  </label>
                  <input
                    type="text"
                    value={formAlarms}
                    onChange={(e) => setFormAlarms(e.target.value)}
                    placeholder="Ej. ALM_2026_R2"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Avifauna en este aero
                  </label>
                  <select
                    value={formAvifauna}
                    onChange={(e) =>
                      setFormAvifauna(
                        e.target.value as 'none' | 'auto' | 'manual'
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  >
                    <option value="none">No dispone</option>
                    <option value="auto">Sí — Automático</option>
                    <option value="manual">Sí — Manual</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={formChiroptera}
                      onChange={(e) => setFormChiroptera(e.target.checked)}
                      className="h-4 w-4 rounded text-emerald-500"
                    />
                    <span>Dispone de Quirópteros</span>
                  </label>
                </div>

                {/* Tecnólogos INDEPENDIENTES para Avifauna Automática y Quirópteros */}
                {(formAvifauna === 'auto' || formChiroptera) && (
                  <div className="space-y-3 rounded-xl border border-sky-500/30 bg-sky-500/[0.04] dark:bg-[#182230] p-3.5 sm:col-span-2">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {formAvifauna === 'auto' && (
                        <div>
                          <label className="block font-bold text-sky-800 dark:text-sky-300">
                            Tecnólogo de Avifauna Automática
                          </label>
                          <select
                            value={formAviTech}
                            onChange={(e) => setFormAviTech(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                          >
                            <option value="">— Seleccionar tecnólogo Avifauna —</option>
                            {availableFaunaTechnologists.map((ft) => (
                              <option key={ft} value={ft}>
                                {ft}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {formChiroptera && (
                        <div>
                          <label className="block font-bold text-purple-800 dark:text-purple-300">
                            Tecnólogo de Quirópteros
                          </label>
                          <select
                            value={formChiroTech}
                            onChange={(e) => setFormChiroTech(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                          >
                            <option value="">— Seleccionar tecnólogo Quirópteros —</option>
                            {availableChiropteraTechnologists.map((ft) => (
                              <option key={ft} value={ft}>
                                {ft}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>

                    <div className="border-t border-slate-200/70 pt-2.5 dark:border-[#223042]">
                      <span className="block text-[10px] font-semibold text-slate-500">
                        Gestionar catálogo de tecnólogos ambientales (pulsar papelera para quitar):
                      </span>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {availableFaunaTechnologists.map((ft) => (
                          <span
                            key={ft}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                          >
                            <span>{ft}</span>
                            <button
                              type="button"
                              onClick={() => void handleRemoveFaunaTech(ft)}
                              title={`Quitar «${ft}» del listado`}
                              className="rounded p-0.5 text-red-500 hover:bg-red-500/15"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          value={newFaunaTechInput}
                          onChange={(e) => setNewFaunaTechInput(e.target.value)}
                          placeholder="Incluir nuevo tecnólogo ambiental…"
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => void handleAddFaunaTech()}
                          className="rounded-lg bg-slate-200 px-3 py-1 font-semibold text-slate-800 dark:bg-[#212e40] dark:text-slate-200"
                        >
                          Incluir
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Observaciones
                  </label>
                  <textarea
                    rows={2}
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  />
                </div>
              </div>

              {errorMsg && (
                <div
                  className={`flex items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-700 transition-opacity duration-[3500ms] dark:text-red-300 ${
                    errorFading ? 'opacity-0' : 'opacity-100'
                  }`}
                >
                  <span>{errorMsg}</span>
                  <button
                    type="button"
                    onClick={() => setErrorMsg(null)}
                    className="shrink-0 underline hover:text-red-950 dark:hover:text-white"
                  >
                    Cerrar
                  </button>
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-[#223042]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 hover:bg-emerald-400"
                >
                  {editingTurbine ? 'Guardar cambios' : 'Crear aerogenerador'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Duplicar N aerogeneradores */}
      {dupTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmDuplicate}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Duplicar aerogenerador «{dupTarget.turbineNumber}»
            </h3>
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Cantidad de máquinas a crear (1 – 200)
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  autoFocus
                  value={dupCount}
                  onChange={(e) => setDupCount(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                />
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={dupAutoInc}
                  onChange={(e) => setDupAutoInc(e.target.checked)}
                  className="h-4 w-4 rounded text-emerald-500"
                />
                <span>Incrementar numeración automáticamente (ej. AE02, AE03…)</span>
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDupTarget(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Crear {dupCount} aerogenerador(es)
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Exportación Excel y PDF con contexto */}
      {exportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-[#223042]">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Exportar Aerogeneradores a Excel o PDF
              </h3>
              <button
                type="button"
                onClick={() => setExportOpen(false)}
                className="rounded-lg p-1 text-slate-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="rounded-xl bg-slate-100/80 px-3 py-2 text-[11px] text-slate-600 dark:bg-[#182230] dark:text-slate-300">
                Ámbito en cabecera: <strong>{buildExportContextSubtitle()}</strong>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#223042] dark:bg-[#182230]">
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    checked={exportScope === 'filtered'}
                    onChange={() => setExportScope('filtered')}
                  />
                  <span>Vista filtrada actual ({sortedItems.length} máquinas)</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    checked={exportScope === 'all'}
                    onChange={() => setExportScope('all')}
                  />
                  <span>Todos los aerogeneradores de todos los parques</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-3 dark:border-[#223042] dark:bg-[#182230]">
                {TURBINE_EXPORT_COLS.map((c) => (
                  <label key={c.id} className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={exportCols.includes(c.id)}
                      onChange={() => {
                        if (exportCols.includes(c.id)) {
                          if (exportCols.length > 1) {
                            setExportCols(exportCols.filter((x) => x !== c.id));
                          }
                        } else {
                          setExportCols([...exportCols, c.id]);
                        }
                      }}
                    />
                    <span>{c.label}</span>
                  </label>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setExportOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const rows = await prepareExportData();
                    exportTableToExcelWithContext({
                      filePrefix: 'PSPnet_Aerogeneradores',
                      sheetName: 'Aerogeneradores',
                      title: 'PSPnet Manager — Inventario Técnico de Aerogeneradores',
                      contextSubtitle: buildExportContextSubtitle(),
                      columns: TURBINE_EXPORT_COLS.filter((c) =>
                        exportCols.includes(c.id)
                      ),
                      rows,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const rows = await prepareExportData();
                    exportTableToPdfWithContext({
                      filePrefix: 'PSPnet_Aerogeneradores',
                      title: 'PSPnet Manager — Inventario Técnico de Aerogeneradores',
                      contextSubtitle: buildExportContextSubtitle(),
                      columns: TURBINE_EXPORT_COLS.filter((c) =>
                        exportCols.includes(c.id)
                      ),
                      rows,
                    });
                  }}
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

      {/* Código random obligatorio también al borrar un aerogenerador individual */}
      <ConfirmDialog
        open={deleteTarget !== null}
        requireChallengeCode
        title="Eliminar aerogenerador"
        description={
          deleteTarget
            ? `¿Seguro que deseas eliminar la máquina «${deleteTarget.turbineNumber}»? Podrás deshacerlo.`
            : ''
        }
        confirmLabel="Sí, eliminar aerogenerador"
        onConfirm={async () => {
          if (deleteTarget) {
            await windTurbineRepository.deleteMany([deleteTarget.id]);
            setDeleteTarget(null);
            setFeedback('Aerogenerador eliminado.');
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={confirmBulkDelete}
        requireChallengeCode
        title={`Eliminar ${selectedIds.size} aerogeneradores`}
        description={`Se eliminarán las ${selectedIds.size} máquinas seleccionadas.`}
        confirmLabel="Sí, eliminar seleccionados"
        onConfirm={async () => {
          setConfirmBulkDelete(false);
          const cnt = await windTurbineRepository.deleteMany(
            Array.from(selectedIds)
          );
          setSelectedIds(new Set());
          setSelectionMode(false);
          setFeedback(`Eliminados ${cnt} aerogeneradores.`);
        }}
        onCancel={() => setConfirmBulkDelete(false)}
      />
    </div>
  );
};
