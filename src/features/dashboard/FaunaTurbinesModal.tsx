import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDownAZ,
  ArrowUpDown,
  FileSpreadsheet,
  FileText,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import { db } from '../../storage/db';
import { renderIconBySpec } from '../../components/ui/DeviceIconBadge';
import {
  exportTableToExcelWithContext,
  exportTableToPdfWithContext,
  type ReportColumnSpec,
} from '../../utils/contextualReportExport';
import { normalizeForSearch } from '../../utils/sanitize';

export type FaunaModalKind = 'avifauna' | 'chiroptera' | null;

interface FaunaTurbinesModalProps {
  kind: FaunaModalKind;
  onClose: () => void;
}

type FaunaColId =
  | 'installation'
  | 'turbineNumber'
  | 'mode'
  | 'technologist'
  | 'model'
  | 'faunaTech'
  | 'plcType'
  | 'swVersion';

export const FaunaTurbinesModal: React.FC<FaunaTurbinesModalProps> = ({
  kind,
  onClose,
}) => {
  const [instFilter, setInstFilter] = useState('all');
  const [techFilter, setTechFilter] = useState('all');
  const [modeFilter, setModeFilter] = useState<'all' | 'auto' | 'manual'>('all');
  const [query, setQuery] = useState('');
  const [sortField, setSortField] = useState<FaunaColId>('turbineNumber');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [showColPicker, setShowColPicker] = useState(false);

  const allColumns: Array<{ id: FaunaColId; label: string; avifaunaOnly?: boolean }> = [
    { id: 'installation', label: 'Nombre Instalación' },
    { id: 'turbineNumber', label: 'Nº de Aero' },
    { id: 'mode', label: 'Modo (Auto / Manual)', avifaunaOnly: true },
    { id: 'technologist', label: 'Tecnólogo Aero' },
    { id: 'model', label: 'Modelo' },
    { id: 'faunaTech', label: 'Tecnólogo Dispositivo' },
    { id: 'plcType', label: 'Tipo PLC' },
    { id: 'swVersion', label: 'Versión SW' },
  ];

  const [visibleCols, setVisibleCols] = useState<FaunaColId[]>([
    'installation',
    'turbineNumber',
    'mode',
    'technologist',
    'model',
    'faunaTech',
  ]);

  const data = useLiveQuery(
    async () => {
      if (!kind) return null;
      const [installations, turbines] = await Promise.all([
        db.installations.toArray(),
        db.windTurbines.toArray(),
      ]);
      const instMap = new Map(installations.map((i) => [i.id, i.name]));
      const matching = turbines.filter((t) =>
        kind === 'avifauna'
          ? t.avifaunaMode === 'auto' || t.avifaunaMode === 'manual'
          : Boolean(t.hasChiroptera)
      );
      return { installations, instMap, matching };
    },
    [kind],
    null
  );

  const effectiveColumns: ReportColumnSpec[] = useMemo(() => {
    return allColumns
      .filter((c) => (kind === 'chiroptera' ? !c.avifaunaOnly : true))
      .filter((c) => visibleCols.includes(c.id))
      .map((c) => ({ id: c.id, label: c.label }));
  }, [kind, visibleCols]);

  const rows = useMemo(() => {
    if (!data) return [];
    const q = normalizeForSearch(query);
    const filtered = data.matching.filter((t) => {
      if (instFilter !== 'all' && t.installationId !== instFilter) return false;
      if (techFilter !== 'all' && (t.technologist || '') !== techFilter) {
        return false;
      }
      if (
        kind === 'avifauna' &&
        modeFilter !== 'all' &&
        t.avifaunaMode !== modeFilter
      ) {
        return false;
      }
      if (!q) return true;
      const pName = data.instMap.get(t.installationId) ?? '';
      return normalizeForSearch(
        `${pName} ${t.turbineNumber} ${t.technologist} ${t.model} ${t.faunaTechnologist ?? ''} ${t.plcType}`
      ).includes(q);
    });

    const mapped = filtered.map((t) => ({
      id: t.id,
      installation: data.instMap.get(t.installationId) ?? 'Parque',
      turbineNumber: t.turbineNumber,
      mode:
        t.avifaunaMode === 'auto'
          ? 'Automático'
          : t.avifaunaMode === 'manual'
            ? 'Manual'
            : 'Automático',
      technologist: t.technologist || '—',
      model: t.model || '—',
      faunaTech:
        kind === 'avifauna'
          ? t.avifaunaTechnologist || t.faunaTechnologist || '—'
          : t.chiropteraTechnologist || t.faunaTechnologist || '—',
      plcType: t.plcType || '—',
      swVersion: t.swVersion || '—',
    }));

    mapped.sort((a, b) => {
      const va = a[sortField] ?? '';
      const vb = b[sortField] ?? '';
      const cmp = va.localeCompare(vb, 'es', { numeric: true });
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return mapped;
  }, [data, instFilter, kind, modeFilter, query, sortDir, sortField, techFilter]);

  if (!kind || !data) return null;

  const distinctParks = Array.from(
    new Set(data.matching.map((t) => t.installationId))
  ).map((id) => ({ id, name: data.instMap.get(id) ?? id }));

  const distinctTechs = Array.from(
    new Set(data.matching.map((t) => t.technologist).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, 'es'));

  const buildContextSubtitle = (): string => {
    const parts: string[] = [];
    parts.push(
      instFilter === 'all'
        ? 'Instalación: Todos los parques'
        : `Instalación: ${data.instMap.get(instFilter) ?? ''}`
    );
    if (kind === 'avifauna' && modeFilter !== 'all') {
      parts.push(`Modo: ${modeFilter === 'auto' ? 'Automático' : 'Manual'}`);
    }
    if (techFilter !== 'all') parts.push(`Tecnólogo: ${techFilter}`);
    if (query.trim()) parts.push(`Filtro: «${query.trim()}»`);
    return parts.join('  |  ');
  };

  const title =
    kind === 'avifauna'
      ? `Aerogeneradores con Avifauna (${rows.length})`
      : `Aerogeneradores con Quirópteros (${rows.length})`;

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-[#223042]">
          <div className="flex items-center gap-2.5">
            <span
              className={`rounded-xl p-2.5 ${
                kind === 'avifauna'
                  ? 'bg-sky-500/15 text-sky-500'
                  : 'bg-purple-500/15 text-purple-500'
              }`}
            >
              {renderIconBySpec(
                kind === 'avifauna' ? 'bird_avifauna' : 'bat_chiroptera',
                'h-5 w-5'
              )}
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Filtra, ordena, personaliza las columnas visibles y exporta en Excel o PDF.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setShowColPicker((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 dark:border-[#2a3a4e] dark:text-slate-200"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>Campos tabla</span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportTableToExcelWithContext({
                  filePrefix:
                    kind === 'avifauna'
                      ? 'PSPnet_Avifauna'
                      : 'PSPnet_Quiropteros',
                  sheetName: kind === 'avifauna' ? 'Avifauna' : 'Quiropteros',
                  title: `PSPnet Manager — ${title}`,
                  contextSubtitle: buildContextSubtitle(),
                  columns: effectiveColumns,
                  rows,
                })
              }
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={() =>
                exportTableToPdfWithContext({
                  filePrefix:
                    kind === 'avifauna'
                      ? 'PSPnet_Avifauna'
                      : 'PSPnet_Quiropteros',
                  title: `PSPnet Manager — ${title}`,
                  contextSubtitle: buildContextSubtitle(),
                  columns: effectiveColumns,
                  rows,
                })
              }
              className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3 py-1.5 font-bold text-white hover:bg-sky-500"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Selector de campos visibles */}
        {showColPicker && (
          <div className="mt-3 flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-[#223042] dark:bg-[#182230]">
            {allColumns
              .filter((c) => (kind === 'chiroptera' ? !c.avifaunaOnly : true))
              .map((c) => (
                <label
                  key={c.id}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 dark:border-[#2a3a4e] dark:bg-[#182230]"
                >
                  <input
                    type="checkbox"
                    checked={visibleCols.includes(c.id)}
                    onChange={() => {
                      if (visibleCols.includes(c.id)) {
                        if (visibleCols.length > 1) {
                          setVisibleCols(visibleCols.filter((x) => x !== c.id));
                        }
                      } else {
                        setVisibleCols([...visibleCols, c.id]);
                      }
                    }}
                  />
                  <span>{c.label}</span>
                </label>
              ))}
          </div>
        )}

        {/* Barra de filtros y ordenación */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar aero, modelo, DTBird…"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-1.5 pr-3 pl-8 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
            />
          </div>

          <select
            value={instFilter}
            onChange={(e) => setInstFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
          >
            <option value="all">Todos los parques</option>
            {distinctParks.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          {kind === 'avifauna' && (
            <select
              value={modeFilter}
              onChange={(e) =>
                setModeFilter(e.target.value as 'all' | 'auto' | 'manual')
              }
              className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
            >
              <option value="all">Modo: Auto y Manual</option>
              <option value="auto">Sólo Automático</option>
              <option value="manual">Sólo Manual</option>
            </select>
          )}

          <select
            value={techFilter}
            onChange={(e) => setTechFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
          >
            <option value="all">Todos los tecnólogos</option>
            {distinctTechs.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <ArrowDownAZ className="h-4 w-4 shrink-0 text-emerald-500" />
            <select
              value={`${sortField}:${sortDir}`}
              onChange={(e) => {
                const [f, d] = e.target.value.split(':') as [
                  FaunaColId,
                  'asc' | 'desc',
                ];
                setSortField(f);
                setSortDir(d);
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-2 py-1.5 font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
            >
              <option value="turbineNumber:asc">Nº Aero (Asc)</option>
              <option value="turbineNumber:desc">Nº Aero (Desc)</option>
              <option value="installation:asc">Instalación (A → Z)</option>
              <option value="technologist:asc">Tecnólogo (A → Z)</option>
              <option value="model:asc">Modelo (A → Z)</option>
            </select>
          </div>
        </div>

        {/* Tabla */}
        <div className="mt-4 max-h-[50vh] overflow-auto rounded-xl border border-slate-200 dark:border-[#223042]">
          {rows.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No hay aerogeneradores que coincidan con el filtro seleccionado.
            </p>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 text-[11px] text-slate-600 uppercase dark:bg-[#182230] dark:text-slate-400">
                <tr>
                  {effectiveColumns.map((col) => (
                    <th
                      key={col.id}
                      onClick={() => {
                        const cid = col.id as FaunaColId;
                        if (sortField === cid) {
                          setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                        } else {
                          setSortField(cid);
                          setSortDir('asc');
                        }
                      }}
                      className="cursor-pointer px-3 py-2.5 font-semibold hover:text-emerald-500"
                    >
                      <span className="inline-flex items-center gap-1">
                        {col.label}
                        <ArrowUpDown className="h-3 w-3 opacity-60" />
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-900/40"
                  >
                    {effectiveColumns.map((col) => (
                      <td
                        key={col.id}
                        className={`px-3 py-2 ${
                          col.id === 'turbineNumber'
                            ? 'font-mono font-bold text-emerald-700 dark:text-emerald-300'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {r[col.id as FaunaColId]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
