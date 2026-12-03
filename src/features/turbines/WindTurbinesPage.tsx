import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import {
  ArrowDownAZ,
  ArrowUpDown,
  CheckSquare,
  Copy,
  Download,
  Fan,
  FileSpreadsheet,
  FileText,
  Pencil,
  Plus,
  Search,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import { WIND_TECHNOLOGISTS } from '../../domain/models/catalogs';
import type { WindTurbine } from '../../domain/models/entities';
import { installationRepository } from '../../storage/repositories/installationRepository';
import {
  windTurbineRepository,
  type WindTurbineListItem,
} from '../../storage/repositories/windTurbineRepository';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { renderIconBySpec } from '../../components/ui/DeviceIconBadge';
import { getSpainFileTimestamp } from '../../utils/sanitize';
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
  { id: 'technologist', label: 'Tecnólogo' },
  { id: 'model', label: 'Modelo' },
  { id: 'plcType', label: 'Tipo de PLC' },
  { id: 'swVersion', label: 'Versión SW' },
  { id: 'alarmsVersion', label: 'Versión Alarmas' },
  { id: 'avifauna', label: 'Avifauna / Quirópteros' },
  { id: 'notes', label: 'Observaciones' },
];

export const WindTurbinesPage: React.FC = () => {
  const { readOnly } = useAppContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const selectedInstallationId = searchParams.get('installationId') ?? 'all';
  const [query, setQuery] = useState('');
  const [techFilter, setTechFilter] = useState('all');
  const [plcFilter, setPlcFilter] = useState('all');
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
  const [formNotes, setFormNotes] = useState('');

  // Duplicación masiva
  const [dupTarget, setDupTarget] = useState<WindTurbine | null>(null);
  const [dupCount, setDupCount] = useState(1);
  const [dupAutoInc, setDupAutoInc] = useState(true);

  // Borrado y Exportación
  const [deleteTarget, setDeleteTarget] = useState<WindTurbine | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportScope, setExportScope] = useState<'filtered' | 'all'>('filtered');
  const [exportCols, setExportCols] = useState<string[]>(
    TURBINE_EXPORT_COLS.slice(0, 7).map((c) => c.id)
  );

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const sortedItems = useMemo(() => {
    const arr = [...rawItems];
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
  }, [rawItems, sortDir, sortField]);

  const toggleSort = (f: TurbineSortField) => {
    if (sortField === f) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(f);
      setSortDir('asc');
    }
  };

  const openCreateModal = () => {
    setEditingTurbine(null);
    const initialInst =
      selectedInstallationId !== 'all'
        ? selectedInstallationId
        : selectableInstallations[0]?.id ?? '';
    setFormInstId(initialInst);
    setFormNumber('AE01');
    const park = selectableInstallations.find((i) => i.id === initialInst);
    setFormTech(park?.turbineTechnologists?.[0] ?? 'Gamesa');
    setFormModel('');
    setFormPlc('');
    setFormSw('');
    setFormAlarms('');
    setFormAvifauna('none');
    setFormChiroptera(false);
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
          notes: formNotes,
        });
        setFeedback(`Aerogenerador «${formNumber}» actualizado.`);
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
          notes: formNotes,
        });
        setFeedback(`Aerogenerador «${formNumber}» registrado.`);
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

  const prepareExportData = async (): Promise<Array<Record<string, string>>> => {
    const source: WindTurbineListItem[] =
      exportScope === 'filtered'
        ? sortedItems
        : await windTurbineRepository.search({});

    return source.map(({ turbine: t, installationName }) => {
      const aviParts: string[] = [];
      if (t.avifaunaMode === 'auto') aviParts.push('Avifauna Auto');
      else if (t.avifaunaMode === 'manual') aviParts.push('Avifauna Manual');
      if (t.hasChiroptera) aviParts.push('Quirópteros Auto');

      return {
        installation: installationName,
        turbineNumber: t.turbineNumber,
        technologist: t.technologist,
        model: t.model,
        plcType: t.plcType,
        swVersion: t.swVersion,
        alarmsVersion: t.alarmsVersion,
        avifauna: aviParts.join(' + '),
        notes: t.notes,
      };
    });
  };

  const handleExportExcel = async () => {
    const rows = await prepareExportData();
    const activeCols = TURBINE_EXPORT_COLS.filter((c) =>
      exportCols.includes(c.id)
    );
    const sheetRows = rows.map((r) => {
      const obj: Record<string, string> = {};
      for (const c of activeCols) {
        obj[c.label] = r[c.id] ?? '';
      }
      return obj;
    });
    const ws = XLSX.utils.json_to_sheet(sheetRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Aerogeneradores');
    XLSX.writeFile(
      wb,
      `PSPnet_Aerogeneradores_${getSpainFileTimestamp(false)}.xlsx`
    );
  };

  const handleExportPdf = async () => {
    const rows = await prepareExportData();
    const activeCols = TURBINE_EXPORT_COLS.filter((c) =>
      exportCols.includes(c.id)
    );
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
    });
    const pageW = 297;
    const pageH = 210;
    const margin = 10;
    const usableW = pageW - margin * 2;
    const colW = usableW / Math.max(1, activeCols.length);

    const drawHeader = (page: number) => {
      pdf.setFillColor(15, 23, 42);
      pdf.roundedRect(margin, margin, usableW, 15, 2, 2, 'F');
      pdf.setTextColor(16, 185, 129);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.text(
        'PSPnet Manager — Inventario Técnico de Aerogeneradores',
        margin + 4,
        margin + 6.5
      );
      pdf.setTextColor(241, 245, 249);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.5);
      pdf.text(
        `Total máquinas: ${rows.length}  |  Fecha (España): ${new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' }).format(new Date())}`,
        margin + 4,
        margin + 12
      );
      pdf.setTextColor(148, 163, 184);
      pdf.text(`Pág. ${page}`, pageW - margin - 4, margin + 6.5, {
        align: 'right',
      });

      const thY = margin + 18;
      pdf.setFillColor(226, 232, 240);
      pdf.rect(margin, thY, usableW, 7, 'F');
      pdf.setTextColor(15, 23, 42);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.5);
      activeCols.forEach((c, idx) => {
        pdf.text(c.label.slice(0, 22), margin + idx * colW + 1.5, thY + 4.7);
      });
    };

    let page = 1;
    drawHeader(page);
    let y = margin + 25;

    rows.forEach((r, rIdx) => {
      if (y + 7 > pageH - margin) {
        pdf.addPage('a4', 'landscape');
        page += 1;
        drawHeader(page);
        y = margin + 25;
      }
      if (rIdx % 2 === 1) {
        pdf.setFillColor(248, 250, 252);
        pdf.rect(margin, y, usableW, 6.8, 'F');
      }
      pdf.setDrawColor(226, 232, 240);
      pdf.line(margin, y + 6.8, margin + usableW, y + 6.8);
      pdf.setTextColor(30, 41, 59);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7);
      activeCols.forEach((c, cIdx) => {
        const val = r[c.id] ?? '';
        const maxCh = Math.max(8, Math.floor(colW / 1.7));
        pdf.text(
          val.length > maxCh ? `${val.slice(0, maxCh - 1)}…` : val,
          margin + cIdx * colW + 1.5,
          y + 4.5
        );
      });
      y += 6.8;
    });

    pdf.save(`PSPnet_Aerogeneradores_${getSpainFileTimestamp(false)}.pdf`);
  };

  return (
    <div className="space-y-6">
      {/* Cabecera con acciones separadas entre Utilidades y Alta */}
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
              Parque, número de máquina, tecnólogo, modelo, tipo de PLC, versión SW y versión de alarmas.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {selectableInstallations.length > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-900/60">
              <button
                type="button"
                disabled={readOnly}
                onClick={() => {
                  setSelectionMode((v) => {
                    if (v) setSelectedIds(new Set());
                    return !v;
                  });
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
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
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-white dark:text-sky-300 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Exportar Excel / PDF</span>
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={readOnly || selectableInstallations.length === 0}
            onClick={openCreateModal}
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
              onClick={() =>
                setSelectedIds(new Set(sortedItems.map((i) => i.turbine.id)))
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
            <span>Eliminar seleccionados ({selectedIds.size})</span>
          </button>
        </div>
      )}

      {selectableInstallations.length === 0 && (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-800 dark:bg-[#111921]">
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

      {feedback && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline"
          >
            Cerrar
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Filtros y Ordenación todos con cabecera explícita */}
      {selectableInstallations.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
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
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="all">Todos los parques</option>
                {selectableInstallations.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.name}
                  </option>
                ))}
              </select>
            </div>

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
                  placeholder="Máquina, modelo, PLC, SW o alarmas…"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-8 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                Tecnólogo
              </label>
              <select
                value={techFilter}
                onChange={(e) => setTechFilter(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="all">Todos los tecnólogos</option>
                {distinctTechs.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                Tipo de PLC
              </label>
              <select
                value={plcFilter}
                onChange={(e) => setPlcFilter(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                <option value="all">Todos los PLC</option>
                {distinctPlcs.map((p) => (
                  <option key={p} value={p}>
                    {p}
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
                      TurbineSortField,
                      SortDir,
                    ];
                    setSortField(f);
                    setSortDir(d);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
          </div>
        </section>
      )}

      {/* Tabla principal de aerogeneradores */}
      {selectableInstallations.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Aerogeneradores registrados ({sortedItems.length})
            </h2>
            <span className="text-xs text-slate-500">
              Usa el botón duplicar (📋) para generar del AE01 al AE25 en un solo paso
            </span>
          </div>

          {sortedItems.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-slate-800">
              <Fan className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                No hay aerogeneradores registrados en esta vista todavía.
              </p>
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] tracking-wider text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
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
                      Tipo de PLC
                    </th>
                    <th className="px-3 py-2.5 font-semibold">Versión SW</th>
                    <th className="px-3 py-2.5 font-semibold">Versión Alarmas</th>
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
                          <span>{installationName}</span>
                        </div>
                      </td>
                      <td className="px-3 py-3 font-mono font-bold text-emerald-700 dark:text-emerald-300">
                        <div className="flex items-center gap-1.5">
                          <span>{t.turbineNumber}</span>
                          {t.avifaunaMode && t.avifaunaMode !== 'none' && (
                            <span className="rounded bg-sky-500/15 px-1.5 py-0.2 font-sans text-[9px] font-bold text-sky-700 dark:text-sky-300">
                              Avifauna ({t.avifaunaMode === 'auto' ? 'Auto' : 'Manual'})
                            </span>
                          )}
                          {t.hasChiroptera && (
                            <span className="rounded bg-purple-500/15 px-1.5 py-0.2 font-sans text-[9px] font-bold text-purple-700 dark:text-purple-300">
                              Quirópteros
                            </span>
                          )}
                        </div>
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
        </section>
      )}

      {/* Modal Crear / Editar Aerogenerador */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#111921]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {editingTurbine
                  ? `Editar aerogenerador — ${editingTurbine.turbineNumber}`
                  : 'Nuevo aerogenerador'}
              </h2>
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
                    onChange={(e) => setFormInstId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
                    placeholder="Ej. AE01, WTG-05, T12…"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Tecnólogo
                  </label>
                  <input
                    type="text"
                    list="wind-tech-datalist"
                    value={formTech}
                    onChange={(e) => setFormTech(e.target.value)}
                    placeholder="Ej. Gamesa, Vestas, GE, Nordex, Acciona…"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <datalist id="wind-tech-datalist">
                    {WIND_TECHNOLOGISTS.map((wt) => (
                      <option key={wt} value={wt} />
                    ))}
                  </datalist>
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
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Sistema Avifauna en este aero
                  </label>
                  <select
                    value={formAvifauna}
                    onChange={(e) =>
                      setFormAvifauna(
                        e.target.value as 'none' | 'auto' | 'manual'
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
                    <span>Dispone de sistema Quirópteros (Automático)</span>
                  </label>
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Observaciones
                  </label>
                  <textarea
                    rows={2}
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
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
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#111921]"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Duplicar aerogenerador «{dupTarget.turbineNumber}»
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Genera múltiples máquinas conservando tecnólogo, modelo, PLC, SW y alarmas.
            </p>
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
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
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

      {/* Modal Exportación Excel y PDF */}
      {exportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#111921]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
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
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
                <span className="block font-bold text-slate-800 dark:text-slate-200">
                  Alcance
                </span>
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

              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/50">
                <span className="block font-bold text-slate-800 dark:text-slate-200">
                  Columnas a exportar
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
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
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setExportOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportExcel()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportPdf()}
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
        title="Eliminar aerogenerador"
        description={
          deleteTarget
            ? `¿Seguro que deseas eliminar la máquina «${deleteTarget.turbineNumber}»? Podrás deshacerlo.`
            : ''
        }
        confirmLabel="Sí, eliminar"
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
