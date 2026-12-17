import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import {
  applyJsonVersionForSingleDiscrepancy,
  type BackupFreshnessComparison,
  type DiscrepancyItemDetail,
} from '../../storage/localFolderSync';
import { appActionUndoService } from '../../storage/appActionUndoService';
import { formatDateTimeEs, normalizeForSearch } from '../../utils/sanitize';

interface SyncDiscrepanciesInspectorModalProps {
  open: boolean;
  comparison: BackupFreshnessComparison | null;
  folderName?: string;
  readOnly: boolean;
  onSaveAppToFolder?: () => Promise<void>;
  onRequestRestoreFullJson: () => void;
  onAfterSingleItemApplied: () => Promise<void>;
  onClose: () => void;
}

export const SyncDiscrepanciesInspectorModal: React.FC<
  SyncDiscrepanciesInspectorModalProps
> = ({
  open,
  comparison,
  folderName,
  readOnly,
  onSaveAppToFolder,
  onRequestRestoreFullJson,
  onAfterSingleItemApplied,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [parkFilter, setParkFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [stateFilter, setStateFilter] = useState<
    'all' | 'only_in_app' | 'only_in_json' | 'modified'
  >('all');
  const [expandedRowIds, setExpandedRowIds] = useState<Set<string>>(new Set());
  const [showUnchangedContext, setShowUnchangedContext] = useState(false);
  const [pendingSingleItem, setPendingSingleItem] =
    useState<DiscrepancyItemDetail | null>(null);
  const [applyingSingleId, setApplyingSingleId] = useState<string | null>(null);

  const items = comparison?.discrepancyReport.items ?? [];

  const distinctParks = useMemo(
    () =>
      Array.from(new Set(items.map((i) => i.installationName))).sort((a, b) =>
        a.localeCompare(b, 'es', { numeric: true })
      ),
    [items]
  );

  const distinctCategories = useMemo(
    () =>
      Array.from(new Set(items.map((i) => i.category))).sort((a, b) =>
        a.localeCompare(b, 'es', { numeric: true })
      ),
    [items]
  );

  const filteredItems = useMemo(() => {
    const q = normalizeForSearch(query);
    return items.filter((it) => {
      if (stateFilter !== 'all' && it.state !== stateFilter) return false;
      if (parkFilter !== 'all' && it.installationName !== parkFilter) {
        return false;
      }
      if (categoryFilter !== 'all' && it.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const fieldsBlob = it.fieldDiffs
        .map((f) => `${f.fieldLabel} ${f.appValue} ${f.jsonValue}`)
        .join(' ');
      return normalizeForSearch(
        `${it.category} ${it.elementName} ${it.installationName} ${it.changedFieldsSummary} ${fieldsBlob}`
      ).includes(q);
    });
  }, [categoryFilter, items, parkFilter, query, stateFilter]);

  if (!open || !comparison) return null;

  const toggleExpandRow = (rowId: string) => {
    setExpandedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  const handleConfirmSingleItemSync = async () => {
    if (!pendingSingleItem || readOnly) return;
    const target = pendingSingleItem;
    setPendingSingleItem(null);
    setApplyingSingleId(target.id);
    try {
      await appActionUndoService.captureBeforeAction(
        `Igualar «${target.elementName}» con versión de «${comparison.fileName}»`
      );
      await applyJsonVersionForSingleDiscrepancy(
        comparison.rawJsonText,
        target
      );
      await onAfterSingleItemApplied();
    } finally {
      setApplyingSingleId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
        {/* Cabecera */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-[#223042]">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Informe Comparativo de Discrepancias (Campo a Campo)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Comparando <strong>Base Local (App Web)</strong> frente al archivo{' '}
              <strong className="font-mono text-emerald-600 dark:text-emerald-400">
                {comparison.fileName}
              </strong>{' '}
              (exportado el {formatDateTimeEs(comparison.fileExportedAt)}).{' '}
              <strong className="text-slate-700 dark:text-slate-200">
                Pincha en cualquier fila para desplegar los valores exactos en App vs JSON.
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Barra de filtros por búsqueda, parque, categoría y estado */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2 left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar equipo, IP, aero, campo…"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
            />
          </div>

          <select
            value={parkFilter}
            onChange={(e) => setParkFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
          >
            <option value="all">
              Todas las instalaciones ({distinctParks.length})
            </option>
            {distinctParks.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
          >
            <option value="all">
              Todas las categorías ({distinctCategories.length})
            </option>
            {distinctCategories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={stateFilter}
            onChange={(e) =>
              setStateFilter(
                e.target.value as
                  | 'all'
                  | 'only_in_app'
                  | 'only_in_json'
                  | 'modified'
              )
            }
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
          >
            <option value="all">Todos los estados ({items.length})</option>
            <option value="modified">Difieren / Modificados</option>
            <option value="only_in_app">Nuevos en App (no están en JSON)</option>
            <option value="only_in_json">Faltan en App (sólo en JSON)</option>
          </select>
        </div>

        {/* Tabla principal interactiva */}
        <div className="mt-3 flex-1 overflow-auto rounded-xl border border-slate-200 dark:border-[#223042]">
          {filteredItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-xs text-slate-500 dark:text-slate-400">
              <CheckCircle2 className="h-7 w-7 text-emerald-500" />
              <p className="mt-2 font-semibold">
                No hay discrepancias que coincidan con el filtro seleccionado.
              </p>
            </div>
          ) : (
            <table className="w-full min-w-[920px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-100 text-[10.5px] font-bold tracking-wider text-slate-600 uppercase dark:bg-[#182230] dark:text-slate-400">
                <tr>
                  <th className="w-8 px-2.5 py-2.5" />
                  <th className="px-3 py-2.5">Instalación / Parque</th>
                  <th className="px-3 py-2.5">Categoría y Elemento</th>
                  <th className="px-3 py-2.5">Estado</th>
                  <th className="px-3 py-2.5">Campos que Difieren</th>
                  <th className="px-3 py-2.5">Última Edición (App / JSON)</th>
                  {!readOnly && (
                    <th className="px-3 py-2.5 text-right">Acción Puntual</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                {filteredItems.map((row) => {
                  const isExpanded = expandedRowIds.has(row.id);
                  const changedFields = row.fieldDiffs.filter(
                    (f) => f.isDifferent
                  );
                  const visibleFields =
                    row.state === 'modified' && !showUnchangedContext
                      ? changedFields
                      : row.fieldDiffs;

                  return (
                    <React.Fragment key={row.id}>
                      <tr
                        onClick={() => toggleExpandRow(row.id)}
                        className={`cursor-pointer transition ${
                          isExpanded
                            ? 'bg-sky-500/[0.08] dark:bg-[#182230]'
                            : 'hover:bg-slate-50/90 dark:hover:bg-slate-900/50'
                        }`}
                      >
                        <td className="px-2.5 py-2.5 text-slate-400">
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4 text-sky-500" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </td>

                        <td className="px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-200">
                          {row.installationName}
                        </td>

                        <td className="px-3 py-2.5">
                          <span className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase">
                            {row.category}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {row.elementName}
                          </span>
                        </td>

                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {row.state === 'only_in_app' && (
                            <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                              Nuevo en App
                            </span>
                          )}
                          {row.state === 'only_in_json' && (
                            <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                              Sólo en JSON
                            </span>
                          )}
                          {row.state === 'modified' && (
                            <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                              Modificado
                            </span>
                          )}
                        </td>

                        <td className="px-3 py-2.5 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                          {row.changedFieldsSummary}
                        </td>

                        <td className="px-3 py-2.5 font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                          {row.appUpdatedAt && (
                            <div>App: {formatDateTimeEs(row.appUpdatedAt)}</div>
                          )}
                          {row.jsonUpdatedAt && (
                            <div>JSON: {formatDateTimeEs(row.jsonUpdatedAt)}</div>
                          )}
                          {!row.appUpdatedAt && !row.jsonUpdatedAt && '—'}
                        </td>

                        {!readOnly && (
                          <td
                            className="px-3 py-2.5 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={applyingSingleId === row.id}
                              onClick={() => setPendingSingleItem(row)}
                              title={
                                row.state === 'only_in_app'
                                  ? 'Quitar este elemento nuevo de la App para igualarlo al JSON'
                                  : row.state === 'only_in_json'
                                    ? 'Recuperar sólo este elemento desde el archivo JSON'
                                    : 'Restaurar en este elemento los valores que tiene en el archivo JSON'
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[10.5px] font-bold text-sky-800 hover:bg-sky-500/20 disabled:opacity-40 dark:text-sky-200"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>
                                {row.state === 'only_in_app'
                                  ? 'Descartar alta local'
                                  : row.state === 'only_in_json'
                                    ? 'Traer del JSON'
                                    : 'Usar versión JSON'}
                              </span>
                            </button>
                          </td>
                        )}
                      </tr>

                      {/* Panel desplegable con comparativa exacta «Valor en App Web vs Valor en Archivo JSON» */}
                      {isExpanded && (
                        <tr className="bg-slate-50/90 dark:bg-[#182230]">
                          <td colSpan={readOnly ? 6 : 7} className="px-6 py-4">
                            <div className="space-y-3 rounded-xl border border-sky-500/35 bg-white p-4 shadow-sm dark:bg-[#121a24]">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-bold text-slate-900 dark:text-white">
                                  Comparativa detallada de propiedades — «
                                  {row.elementName}» ({row.installationName})
                                </span>

                                {row.state === 'modified' &&
                                  row.fieldDiffs.length > changedFields.length && (
                                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                      <input
                                        type="checkbox"
                                        checked={showUnchangedContext}
                                        onChange={(e) =>
                                          setShowUnchangedContext(
                                            e.target.checked
                                          )
                                        }
                                        className="h-3.5 w-3.5 rounded text-sky-600"
                                      />
                                      <span>
                                        Mostrar también campos sin cambios (
                                        {row.fieldDiffs.length -
                                          changedFields.length}
                                        )
                                      </span>
                                    </label>
                                  )}
                              </div>

                              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-[#223042]">
                                <table className="w-full border-collapse text-left text-[11px]">
                                  <thead className="bg-slate-100 text-[10px] font-bold text-slate-600 uppercase dark:bg-[#182230] dark:text-slate-400">
                                    <tr>
                                      <th className="w-52 px-3 py-2">
                                        Campo / Propiedad
                                      </th>
                                      <th className="px-3 py-2 text-emerald-700 dark:text-emerald-300">
                                        Valor actual en la App Web
                                      </th>
                                      <th className="px-3 py-2 text-amber-800 dark:text-amber-300">
                                        Valor en Archivo JSON ({comparison.fileName})
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                                    {visibleFields.map((fd) => (
                                      <tr
                                        key={fd.fieldKey}
                                        className={
                                          fd.isDifferent
                                            ? 'bg-amber-500/[0.07] dark:bg-[#182230]'
                                            : 'opacity-70'
                                        }
                                      >
                                        <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-200">
                                          {fd.fieldLabel}
                                          {fd.isDifferent && (
                                            <span className="ml-1.5 rounded bg-amber-500/20 px-1 py-0.2 text-[9px] font-extrabold text-amber-800 dark:text-amber-200">
                                              DIFIERE
                                            </span>
                                          )}
                                        </td>
                                        <td className="px-3 py-2 font-mono break-words text-slate-900 dark:text-slate-100">
                                          {fd.appValue}
                                        </td>
                                        <td className="px-3 py-2 font-mono break-words text-slate-800 dark:text-slate-200">
                                          {fd.jsonValue}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Confirmación rápida al aplicar una acción puntual sobre una sola fila */}
        {pendingSingleItem && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/45 bg-sky-500/10 px-4 py-2.5 text-xs">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              {pendingSingleItem.state === 'only_in_app'
                ? `¿Descartar «${pendingSingleItem.elementName}» de la App para igualarlo al archivo JSON?`
                : pendingSingleItem.state === 'only_in_json'
                  ? `¿Recuperar únicamente «${pendingSingleItem.elementName}» desde el archivo JSON en tu App?`
                  : `¿Sobrescribir únicamente «${pendingSingleItem.elementName}» con los valores del archivo JSON?`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPendingSingleItem(null)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1 font-medium text-slate-700 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSingleItemSync()}
                className="rounded-lg bg-sky-600 px-3.5 py-1 font-bold text-white hover:bg-sky-500"
              >
                Confirmar cambio puntual
              </button>
            </div>
          </div>
        )}

        {/* Pie de acciones globales */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-xs dark:border-[#223042]">
          <span className="text-slate-500 dark:text-slate-400">
            Mostrando {filteredItems.length} de {items.length} discrepancia(s).
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {folderName && onSaveAppToFolder && !readOnly && (
              <button
                type="button"
                onClick={async () => {
                  onClose();
                  await onSaveAppToFolder();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 font-bold text-emerald-800 hover:bg-emerald-500/25 dark:text-emerald-300"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Guardar datos actuales de la App en Carpeta</span>
              </button>
            )}

            {!readOnly && (
              <button
                type="button"
                onClick={onRequestRestoreFullJson}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 hover:bg-emerald-400"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Restaurar todo desde «{comparison.fileName}»</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 font-medium text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
