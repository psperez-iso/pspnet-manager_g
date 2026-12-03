import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import {
  Download,
  Fan,
  FileSpreadsheet,
  FileText,
  MapPin,
  Network,
  Pencil,
  Plus,
  Search,
  Server,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import {
  INSTALLATION_TYPES,
  INSTALLATION_TYPE_CODES,
  INSTALLATION_TYPE_LABELS,
  VALIDATION_STATUSES,
  VALIDATION_STATUS_LABELS,
  WIND_TECHNOLOGISTS,
  type InstallationType,
  type ValidationStatus,
} from '../../domain/models/catalogs';
import type { Installation } from '../../domain/models/entities';
import {
  installationRepository,
  type InstallationSummaryItem,
} from '../../storage/repositories/installationRepository';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { InstallationTypeBadge } from '../../components/ui/DeviceIconBadge';
import {
  CustomFieldsEditor,
  customFieldRowsToRecord,
  recordToCustomFieldRows,
  type CustomFieldRow,
} from '../../components/ui/CustomFieldsEditor';
import { InstallationOverviewModal } from './InstallationOverviewModal';
import { getSpainFileTimestamp } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

const INST_EXPORT_COLUMNS = [
  { id: 'code', label: 'Código' },
  { id: 'name', label: 'Instalación / Parque' },
  { id: 'type', label: 'Tipología' },
  { id: 'location', label: 'Ubicación' },
  { id: 'status', label: 'Estado' },
  { id: 'power', label: 'P. Nominal / Liberada (MW)' },
  { id: 'turbines', label: 'Nº Aeros / Tecnólogos' },
  { id: 'avifauna', label: 'Avifauna y Quirópteros' },
  { id: 'counts', label: 'Equipos / Armarios / IPs' },
  { id: 'notes', label: 'Observaciones' },
];

export const InstallationsPage: React.FC = () => {
  const { readOnly, settings } = useAppContext();
  const showIds = Boolean(settings?.showTechnicalIds);

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<InstallationType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<ValidationStatus | 'all'>(
    'all'
  );

  // Modal formulario alta / edición
  const [modalOpen, setModalOpen] = useState(false);
  const [editingInstallation, setEditingInstallation] =
    useState<Installation | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [type, setType] = useState<InstallationType>('wind');
  const [location, setLocation] = useState('');
  const [status, setStatus] = useState<ValidationStatus>('in_preparation');

  // Nuevos campos técnicos de parques eólicos / plantas
  const [nominalPowerMw, setNominalPowerMw] = useState('');
  const [releasedPowerMw, setReleasedPowerMw] = useState('');
  const [turbineCount, setTurbineCount] = useState('');
  const [selectedTechnologists, setSelectedTechnologists] = useState<string[]>(
    []
  );
  const [customTechInput, setCustomTechInput] = useState('');

  // Avifauna (Auto y/o Manual por aeros o todos) + Quirópteros (siempre Auto)
  const [avifaunaEnabled, setAvifaunaEnabled] = useState(false);
  const [avifaunaScope, setAvifaunaScope] = useState<
    'specific' | 'all_auto' | 'all_manual'
  >('specific');
  const [avifaunaAutoList, setAvifaunaAutoList] = useState('');
  const [avifaunaManualList, setAvifaunaManualList] = useState('');

  const [chiropteraEnabled, setChiropteraEnabled] = useState(false);
  const [chiropteraAll, setChiropteraAll] = useState(true);
  const [chiropteraAutoList, setChiropteraAutoList] = useState('');

  const [notes, setNotes] = useState('');
  const [customRows, setCustomRows] = useState<CustomFieldRow[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Popup resumen al pulsar sobre el nombre del parque
  const [overviewInstallation, setOverviewInstallation] =
    useState<Installation | null>(null);

  // Exportación Excel / PDF de instalaciones
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [selectedExportCols, setSelectedExportCols] = useState<string[]>(
    INST_EXPORT_COLUMNS.slice(0, 9).map((c) => c.id)
  );

  const [deleteTarget, setDeleteTarget] = useState<Installation | null>(null);

  const summaries = useLiveQuery(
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

  const turbineCountOptions = Array.from({ length: 150 }, (_, i) => i + 1);

  const openCreateModal = () => {
    setEditingInstallation(null);
    setName('');
    setCode('');
    setType('wind');
    setLocation('');
    setStatus('in_preparation');
    setNominalPowerMw('');
    setReleasedPowerMw('');
    setTurbineCount('');
    setSelectedTechnologists([]);
    setCustomTechInput('');
    setAvifaunaEnabled(false);
    setAvifaunaScope('specific');
    setAvifaunaAutoList('');
    setAvifaunaManualList('');
    setChiropteraEnabled(false);
    setChiropteraAll(true);
    setChiropteraAutoList('');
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
    setNominalPowerMw(
      inst.nominalPowerMw !== undefined ? String(inst.nominalPowerMw) : ''
    );
    setReleasedPowerMw(
      inst.releasedPowerMw !== undefined ? String(inst.releasedPowerMw) : ''
    );
    setTurbineCount(
      inst.turbineCount !== undefined ? String(inst.turbineCount) : ''
    );
    setSelectedTechnologists(inst.turbineTechnologists ?? []);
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

    setChiropteraEnabled(Boolean(inst.chiropteraConfig?.enabled));
    setChiropteraAll(inst.chiropteraConfig?.allTurbinesAuto ?? true);
    setChiropteraAutoList(inst.chiropteraConfig?.autoTurbinesList ?? '');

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

  const handleAddCustomTech = () => {
    const clean = customTechInput.trim();
    if (!clean) return;
    if (!selectedTechnologists.includes(clean)) {
      setSelectedTechnologists((prev) => [...prev, clean]);
    }
    setCustomTechInput('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const customFields = customFieldRowsToRecord(customRows);
      const nomMw =
        nominalPowerMw.trim() !== '' ? Number(nominalPowerMw) : undefined;
      const relMw =
        releasedPowerMw.trim() !== '' ? Number(releasedPowerMw) : undefined;
      const tCount =
        turbineCount.trim() !== '' ? Number(turbineCount) : undefined;

      const avifaunaConfig = avifaunaEnabled
        ? {
            enabled: true,
            allTurbinesAuto: avifaunaScope === 'all_auto',
            allTurbinesManual: avifaunaScope === 'all_manual',
            autoTurbinesList:
              avifaunaScope === 'specific' ? avifaunaAutoList.trim() : '',
            manualTurbinesList:
              avifaunaScope === 'specific' ? avifaunaManualList.trim() : '',
          }
        : { enabled: false, autoTurbinesList: '', manualTurbinesList: '' };

      const chiropteraConfig = chiropteraEnabled
        ? {
            enabled: true,
            allTurbinesAuto: chiropteraAll,
            autoTurbinesList: chiropteraAll ? '' : chiropteraAutoList.trim(),
          }
        : { enabled: false, autoTurbinesList: '' };

      if (editingInstallation) {
        await installationRepository.update(editingInstallation.id, {
          name,
          code,
          type,
          location,
          status,
          nominalPowerMw: nomMw,
          releasedPowerMw: relMw,
          turbineCount: tCount,
          turbineTechnologists: selectedTechnologists,
          avifaunaConfig,
          chiropteraConfig,
          notes,
          customFields,
        });
      } else {
        await installationRepository.create({
          name,
          code,
          type,
          location,
          status,
          nominalPowerMw: nomMw,
          releasedPowerMw: relMw,
          turbineCount: tCount,
          turbineTechnologists: selectedTechnologists,
          avifaunaConfig,
          chiropteraConfig,
          notes,
          customFields,
        });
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
            ? 'Quirópteros: Todos Auto'
            : `Quirópteros Auto [${inst.chiropteraConfig.autoTurbinesList}]`
        );
      }

      return {
        code: inst.code ?? '',
        name: inst.name,
        type: `${INSTALLATION_TYPE_CODES[inst.type]} — ${INSTALLATION_TYPE_LABELS[inst.type]}`,
        location: inst.location,
        status: VALIDATION_STATUS_LABELS[inst.status],
        power: `${inst.nominalPowerMw ?? '—'} MW / ${inst.releasedPowerMw ?? '—'} MW`,
        turbines:
          inst.type === 'wind'
            ? `${inst.turbineCount ?? item.turbinesCount} aeros · ${(inst.turbineTechnologists ?? []).join(', ')}`
            : '—',
        avifauna: aviParts.join(' | '),
        counts: `${item.visibleDevicesCount} eq. / ${item.groupsCount} arm. / ${item.ipCount} IPs`,
        notes: inst.notes,
      } as Record<string, string>;
    });
  };

  const handleExportInstallationsExcel = () => {
    const rows = formatInstallationExportRows(summaries);
    const cols = INST_EXPORT_COLUMNS.filter((c) =>
      selectedExportCols.includes(c.id)
    );
    const sheetData = rows.map((r) => {
      const obj: Record<string, string> = {};
      for (const c of cols) obj[c.label] = r[c.id] ?? '';
      return obj;
    });
    const ws = XLSX.utils.json_to_sheet(sheetData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Instalaciones');
    XLSX.writeFile(
      wb,
      `PSPnet_Instalaciones_${getSpainFileTimestamp(false)}.xlsx`
    );
  };

  const handleExportInstallationsPdf = () => {
    const rows = formatInstallationExportRows(summaries);
    const cols = INST_EXPORT_COLUMNS.filter((c) =>
      selectedExportCols.includes(c.id)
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
    const colW = usableW / Math.max(1, cols.length);

    const drawHeader = (page: number) => {
      pdf.setFillColor(15, 23, 42);
      pdf.roundedRect(margin, margin, usableW, 15, 2, 2, 'F');
      pdf.setTextColor(16, 185, 129);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.text(
        'PSPnet Manager — Catálogo Técnico de Instalaciones Renovables',
        margin + 4,
        margin + 6.5
      );
      pdf.setTextColor(241, 245, 249);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.5);
      pdf.text(
        `Total instalaciones: ${rows.length}  |  Fecha: ${new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' }).format(new Date())}`,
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
      pdf.setFontSize(7.2);
      cols.forEach((c, idx) => {
        pdf.text(c.label.slice(0, 22), margin + idx * colW + 1.5, thY + 4.7);
      });
    };

    let page = 1;
    drawHeader(page);
    let y = margin + 25;

    rows.forEach((r, idx) => {
      if (y + 7 > pageH - margin) {
        pdf.addPage('a4', 'landscape');
        page += 1;
        drawHeader(page);
        y = margin + 25;
      }
      if (idx % 2 === 1) {
        pdf.setFillColor(248, 250, 252);
        pdf.rect(margin, y, usableW, 6.8, 'F');
      }
      pdf.setDrawColor(226, 232, 240);
      pdf.line(margin, y + 6.8, margin + usableW, y + 6.8);
      pdf.setTextColor(30, 41, 59);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.8);
      cols.forEach((c, cIdx) => {
        const val = r[c.id] ?? '';
        const maxCh = Math.max(8, Math.floor(colW / 1.65));
        pdf.text(
          val.length > maxCh ? `${val.slice(0, maxCh - 1)}…` : val,
          margin + cIdx * colW + 1.5,
          y + 4.5
        );
      });
      y += 6.8;
    });

    pdf.save(`PSPnet_Instalaciones_${getSpainFileTimestamp(false)}.pdf`);
  };

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Instalaciones
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Pulsa sobre el nombre de cualquier parque para abrir su ficha resumen interactiva de equipos, armarios e IPs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {summaries.length > 0 && (
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2.5 text-xs font-semibold text-sky-800 hover:bg-sky-500/20 dark:text-sky-300"
            >
              <Download className="h-4 w-4" />
              <span>Exportar Excel / PDF</span>
            </button>
          )}

          <button
            type="button"
            disabled={readOnly}
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            <span>Nueva instalación</span>
          </button>
        </div>
      </div>

      {/* Filtros con etiquetas claras */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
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
                placeholder="Nombre, código, tecnólogo, provincia o atributo…"
                className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="all">Todas las tecnologías</option>
              {INSTALLATION_TYPES.map((t) => (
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
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="all">Todos los estados</option>
              {VALIDATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {VALIDATION_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Tabla estructurada con columnas de ancho fijo a la derecha para que Esquema, Inventario, Editar y Eliminar estén SIEMPRE en la misma posición vertical */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Instalaciones encontradas ({summaries.length})
        </h2>

        {summaries.length === 0 ? (
          <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-slate-800">
            <Wind className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
              No hay instalaciones que coincidan con el filtro actual.
            </p>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[900px] table-fixed border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] tracking-wider text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                  <th className="w-[34%] py-2.5 pr-3 font-semibold">
                    Tipología y Parque (clic para resumen)
                  </th>
                  <th className="w-[24%] px-3 py-2.5 font-semibold">
                    Potencia y Datos Técnicos
                  </th>
                  <th className="w-[18%] px-3 py-2.5 font-semibold">
                    Estado e Inventario
                  </th>
                  <th className="w-[240px] py-2.5 pl-3 text-right font-semibold">
                    Accesos y Acciones
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {summaries.map((item) => {
                  const inst = item.installation;
                  return (
                    <tr
                      key={inst.id}
                      className="align-middle transition hover:bg-slate-50/80 dark:hover:bg-slate-900/40"
                    >
                      {/* Columna 1: Icono de tipología (PE, PFV, SET...) + Nombre clicable */}
                      <td className="py-3.5 pr-3">
                        <div className="flex items-start gap-2.5">
                          <InstallationTypeBadge type={inst.type} />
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
                                <span className="rounded bg-slate-200/80 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                  {inst.code}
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
                                <span className="font-mono">
                                  · #{inst.id.slice(0, 6)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Columna 2: MW, nº aeros, tecnólogos, Avifauna / Quirópteros */}
                      <td className="px-3 py-3.5">
                        <div className="space-y-1">
                          {(inst.nominalPowerMw !== undefined ||
                            inst.releasedPowerMw !== undefined) && (
                            <div className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                              P.Nom: {inst.nominalPowerMw ?? '—'} MW · P.Lib:{' '}
                              {inst.releasedPowerMw ?? '—'} MW
                            </div>
                          )}

                          {inst.type === 'wind' && (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300">
                              <strong>
                                {inst.turbineCount ?? item.turbinesCount} aeros
                              </strong>
                              {inst.turbineTechnologists?.length
                                ? ` · ${inst.turbineTechnologists.join(', ')}`
                                : ''}
                            </div>
                          )}

                          <div className="flex flex-wrap gap-1">
                            {inst.avifaunaConfig?.enabled && (
                              <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                                Avifauna
                              </span>
                            )}
                            {inst.chiropteraConfig?.enabled && (
                              <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                                Quirópteros
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Columna 3: Estado y contadores */}
                      <td className="px-3 py-3.5">
                        <StatusBadge status={inst.status} />
                        <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          {item.visibleDevicesCount} eq. · {item.groupsCount} arm. ·{' '}
                          {item.ipCount} IPs
                        </div>
                      </td>

                      {/* Columna 4 FIJA (240px): Botones SIEMPRE alineados exactamente en la misma columna para todas las plantas */}
                      <td className="w-[240px] py-3.5 pl-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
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

                          {inst.type === 'wind' ? (
                            <Link
                              to={`/aerogeneradores?installationId=${inst.id}`}
                              title="Abrir aerogeneradores de este parque"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                            >
                              <Fan className="h-4 w-4" />
                            </Link>
                          ) : (
                            <span className="inline-block h-8 w-8" />
                          )}

                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => openEditModal(inst)}
                            title="Editar ficha de la instalación"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300"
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
        )}
      </section>

      {/* Modal Crear / Editar Instalación con Potencia MW, Tecnólogos, Nº Aeros, Avifauna y Quirópteros */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#111921]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <InstallationTypeBadge type={type} />
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {editingInstallation
                    ? `Editar instalación — ${editingInstallation.name}`
                    : 'Nueva instalación'}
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
                    placeholder="Ej. PE Saso Plano / PFV Aljarafe"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Tipología *
                  </label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as InstallationType)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>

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
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Ubicación / Provincia
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Ej. Zaragoza, Aragón"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    {VALIDATION_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {VALIDATION_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Bloque específico para Parques Eólicos: Nº Aeros, Tecnólogos múltiples, Avifauna y Quirópteros */}
              {type === 'wind' && (
                <div className="space-y-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.04] p-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label className="block font-bold text-slate-800 dark:text-slate-200">
                        Número de aerogeneradores
                      </label>
                      <select
                        value={turbineCount}
                        onChange={(e) => setTurbineCount(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      >
                        <option value="">Sin especificar</option>
                        {turbineCountOptions.map((n) => (
                          <option key={n} value={String(n)}>
                            {n} {n === 1 ? 'aerogenerador' : 'aerogeneradores'}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block font-bold text-slate-800 dark:text-slate-200">
                        Tecnólogos de máquinas del parque (puedes elegir varios)
                      </label>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {WIND_TECHNOLOGISTS.map((wt) => {
                          const active = selectedTechnologists.includes(wt);
                          return (
                            <button
                              key={wt}
                              type="button"
                              onClick={() => toggleTechnologist(wt)}
                              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                                active
                                  ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                              }`}
                            >
                              {wt}
                            </button>
                          );
                        })}
                      </div>
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          value={customTechInput}
                          onChange={(e) => setCustomTechInput(e.target.value)}
                          placeholder="Añadir otro tecnólogo manual…"
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={handleAddCustomTech}
                          className="rounded-lg bg-slate-200 px-3 py-1 font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                        >
                          Añadir
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Avifauna (Auto y/o Manual) */}
                  <div className="rounded-xl border border-slate-200 bg-white/80 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                    <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-slate-900 dark:text-white">
                      <input
                        type="checkbox"
                        checked={avifaunaEnabled}
                        onChange={(e) => setAvifaunaEnabled(e.target.checked)}
                        className="h-4 w-4 rounded text-emerald-500"
                      />
                      <span>El parque dispone de sistema de Avifauna</span>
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
                            <span>Especificar aeros con modo Automático y/o Manual</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5">
                            <input
                              type="radio"
                              checked={avifaunaScope === 'all_auto'}
                              onChange={() => setAvifaunaScope('all_auto')}
                            />
                            <span>Todos los aeros en Automático</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5">
                            <input
                              type="radio"
                              checked={avifaunaScope === 'all_manual'}
                              onChange={() => setAvifaunaScope('all_manual')}
                            />
                            <span>Todos los aeros en Manual</span>
                          </label>
                        </div>

                        {avifaunaScope === 'specific' && (
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                Aeros con Avifauna AUTOMÁTICA (ej. AE01–AE05)
                              </label>
                              <input
                                type="text"
                                value={avifaunaAutoList}
                                onChange={(e) =>
                                  setAvifaunaAutoList(e.target.value)
                                }
                                placeholder="Ej. 5 aeros: AE01, AE02, AE03, AE04, AE05"
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                Aeros con Avifauna MANUAL (ej. AE06, AE07, AE08)
                              </label>
                              <input
                                type="text"
                                value={avifaunaManualList}
                                onChange={(e) =>
                                  setAvifaunaManualList(e.target.value)
                                }
                                placeholder="Ej. 3 aeros: AE06, AE07, AE08"
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Quirópteros (siempre Automático) */}
                  <div className="rounded-xl border border-slate-200 bg-white/80 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                    <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-slate-900 dark:text-white">
                      <input
                        type="checkbox"
                        checked={chiropteraEnabled}
                        onChange={(e) => setChiropteraEnabled(e.target.checked)}
                        className="h-4 w-4 rounded text-emerald-500"
                      />
                      <span>El parque dispone de sistema de Quirópteros (Automático)</span>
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
                            <span>Sólo en aerogeneradores específicos</span>
                          </label>
                        </div>
                        {!chiropteraAll && (
                          <input
                            type="text"
                            value={chiropteraAutoList}
                            onChange={(e) =>
                              setChiropteraAutoList(e.target.value)
                            }
                            placeholder="Indica qué aeros tienen Quirópteros (ej. AE01, AE04, AE10)…"
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                          />
                        )}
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
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              {formError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-700 dark:text-red-300">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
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

      {/* Ventana emergente resumen interactivo al pulsar el nombre del parque */}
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

      {/* Modal Exportación de Instalaciones a Excel y PDF eligiendo columnas */}
      {exportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#111921]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Exportar Instalaciones ({summaries.length}) a Excel o PDF
              </h3>
              <button
                type="button"
                onClick={() => setExportModalOpen(false)}
                className="rounded-lg p-1 text-slate-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900/50">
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
                  className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={handleExportInstallationsExcel}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Excel (.xlsx)</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportInstallationsPdf}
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
    </div>
  );
};
