import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Network,
  Plus,
  Upload,
  Wind,
} from 'lucide-react';
import { db } from '../../storage/db';
import { installationRepository } from '../../storage/repositories/installationRepository';
import {
  buildImportPreview,
  CANONICAL_IMPORT_FIELD_LABELS,
  commitImportPreviewToDatabase,
  downloadSampleExcelTemplate,
  guessCanonicalFieldFromHeader,
  parseWorkbookBuffer,
  type CanonicalImportField,
  type ImportTargetMode,
  type ParsedWorkbookSheet,
} from './excelImportService';
import { useAppContext } from '../../app/AppContext';

export const ImportsPage: React.FC = () => {
  const { readOnly } = useAppContext();

  const installations = useLiveQuery(
    () => installationRepository.listAll(),
    [],
    []
  );
  const savedTemplates = useLiveQuery(
    () => db.importTemplates.toArray(),
    [],
    []
  );

  const [targetInstId, setTargetInstId] = useState<string>('');
  const [mode, setMode] = useState<ImportTargetMode>('network_inventory');
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [sheets, setSheets] = useState<ParsedWorkbookSheet[]>([]);
  const [selectedSheetIdx, setSelectedSheetIdx] = useState<number>(0);
  const [columnMapping, setColumnMapping] = useState<
    Record<string, CanonicalImportField>
  >({});
  const [saveTemplateName, setSaveTemplateName] = useState('');

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const effectiveInstId = targetInstId || installations[0]?.id || '';
  const activeSheet: ParsedWorkbookSheet | undefined = sheets[selectedSheetIdx];

  const applyAutoMapping = (
    sheet: ParsedWorkbookSheet,
    targetMode: ImportTargetMode
  ) => {
    const map: Record<string, CanonicalImportField> = {};
    for (const h of sheet.headers) {
      map[h] = guessCanonicalFieldFromHeader(h, targetMode);
    }
    setColumnMapping(map);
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
          'El libro seleccionado no contiene hojas con filas de datos legibles.'
        );
      }
      setLoadedFileName(file.name);
      setSheets(parsedSheets);
      setSelectedSheetIdx(0);
      applyAutoMapping(parsedSheets[0], mode);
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

  const handleApplySavedTemplate = (tplId: string) => {
    const tpl = savedTemplates.find((t) => t.id === tplId);
    if (!tpl || !activeSheet) return;
    const nextMap: Record<string, CanonicalImportField> = {};
    for (const h of activeSheet.headers) {
      nextMap[h] =
        (tpl.columnMappings[h] as CanonicalImportField | undefined) ??
        guessCanonicalFieldFromHeader(h, mode);
    }
    setColumnMapping(nextMap);
  };

  const previewRows = activeSheet
    ? buildImportPreview({
        rows: activeSheet.rows,
        columnMapping,
        mode,
      })
    : [];

  const handleCommitImport = async () => {
    if (!effectiveInstId || previewRows.length === 0) return;
    setImporting(true);
    setErrorMsg(null);
    try {
      const res = await commitImportPreviewToDatabase({
        installationId: effectiveInstId,
        mode,
        previewRows,
        templateNameToSave: saveTemplateName,
        columnMapping,
      });

      setSheets([]);
      setLoadedFileName(null);
      setSaveTemplateName('');

      setFeedback(
        mode === 'wind_turbines'
          ? `Importación completada: ${res.createdTurbines} aerogeneradores cargados en la instalación.`
          : `Importación completada: ${res.createdDevices} dispositivos, ${res.createdGroups} armarios nuevos y ${res.createdIps} direcciones IP registradas.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al confirmar la importación.'
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Importación Asistida Excel / CSV
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Carga libros .xlsx o .csv en local con limpieza automática de caracteres ocultos, mapeo de columnas y vista previa antes de guardar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadSampleExcelTemplate('network_inventory')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Plantilla Red (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={() => downloadSampleExcelTemplate('wind_turbines')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-500/20 dark:text-sky-300"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Plantilla Aerogeneradores (.xlsx)</span>
          </button>
        </div>
      </div>

      {installations.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-800 dark:bg-[#111921]">
          <Wind className="mx-auto h-9 w-9 text-emerald-500" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
            Crea primero la instalación de destino antes de importar hojas Excel
          </h2>
          <Link
            to="/instalaciones"
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" />
            <span>Ir a Instalaciones</span>
          </Link>
        </section>
      ) : (
        <>
          {feedback && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4" />
                {feedback}
              </span>
              <div className="flex items-center gap-3">
                <Link
                  to={`/esquemas?installationId=${effectiveInstId}`}
                  className="inline-flex items-center gap-1 underline"
                >
                  <Network className="h-3.5 w-3.5" />
                  <span>Abrir Esquema</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="underline"
                >
                  Cerrar
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {/* Paso 1: Configuración de destino y carga de archivo */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  1. Instalación / Parque destino
                </label>
                <select
                  value={effectiveInstId}
                  onChange={(e) => setTargetInstId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  {installations.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  2. Tipo de inventario a importar
                </label>
                <select
                  value={mode}
                  onChange={(e) => {
                    const nextM = e.target.value as ImportTargetMode;
                    setMode(nextM);
                    if (activeSheet) applyAutoMapping(activeSheet, nextM);
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  <option value="network_inventory">
                    Inventario de Red y Direccionamiento IP
                  </option>
                  <option value="wind_turbines">
                    Inventario de Aerogeneradores
                  </option>
                </select>
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  3. Seleccionar libro Excel (.xlsx / .xls) o CSV
                </span>
                <label className="mt-1 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 shadow-sm hover:bg-emerald-400">
                  <Upload className="h-4 w-4" />
                  <span>
                    {loadedFileName ? 'Cambiar archivo…' : 'Cargar archivo local…'}
                  </span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    disabled={readOnly}
                    onChange={(e) => void handleUploadSpreadsheet(e)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* Paso 2: Mapeo de columnas y Vista previa */}
          {activeSheet && (
            <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <FileSpreadsheet className="h-5 w-5 text-emerald-500" />
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Archivo: {loadedFileName} — Cabeceras detectadas en fila {activeSheet.detectedHeaderRowIndex}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Revisa o ajusta qué representa cada columna antes de confirmar la carga.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {sheets.length > 1 && (
                    <select
                      value={selectedSheetIdx}
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        setSelectedSheetIdx(idx);
                        applyAutoMapping(sheets[idx], mode);
                      }}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                      {sheets.map((s, idx) => (
                        <option key={s.sheetName} value={idx}>
                          Hoja: {s.sheetName} ({s.rows.length} filas)
                        </option>
                      ))}
                    </select>
                  )}

                  {savedTemplates.length > 0 && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) handleApplySavedTemplate(e.target.value);
                      }}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                      <option value="">Aplicar plantilla guardada…</option>
                      {savedTemplates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {activeSheet.headers.map((header) => (
                  <div
                    key={header}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/50"
                  >
                    <span className="block truncate font-bold text-slate-800 dark:text-slate-200">
                      Columna «{header}»
                    </span>
                    <select
                      value={columnMapping[header] ?? 'ignore'}
                      onChange={(e) =>
                        setColumnMapping((prev) => ({
                          ...prev,
                          [header]: e.target.value as CanonicalImportField,
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    >
                      {(
                        Object.keys(
                          CANONICAL_IMPORT_FIELD_LABELS
                        ) as CanonicalImportField[]
                      ).map((fieldKey) => (
                        <option key={fieldKey} value={fieldKey}>
                          {CANONICAL_IMPORT_FIELD_LABELS[fieldKey]}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {/* Tabla de Vista Previa */}
              <div>
                <h3 className="text-xs font-bold tracking-wider text-slate-600 uppercase dark:text-slate-400">
                  Vista previa de registros válidos a importar ({previewRows.length})
                </h3>
                <div className="mt-2 max-h-72 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-slate-100 dark:bg-slate-900">
                      <tr className="text-[11px] text-slate-500 uppercase">
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Elemento</th>
                        <th className="px-3 py-2">Clasificación / Detalle</th>
                        <th className="px-3 py-2">IPs / Versiones</th>
                        <th className="px-3 py-2">Avisos</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                      {previewRows.slice(0, 80).map((r) => (
                        <tr key={r.rowNumber}>
                          <td className="px-3 py-1.5 font-mono text-slate-400">
                            {r.rowNumber}
                          </td>
                          <td className="px-3 py-1.5 font-bold text-slate-900 dark:text-white">
                            {r.primaryName}
                          </td>
                          <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">
                            {r.secondaryDetail || '—'}
                          </td>
                          <td className="px-3 py-1.5 font-mono text-emerald-700 dark:text-emerald-300">
                            {r.ipSummary}
                          </td>
                          <td className="px-3 py-1.5">
                            {r.warnings.length > 0 ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                {r.warnings.join('; ')}
                              </span>
                            ) : (
                              <span className="text-[11px] text-emerald-600">OK</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                <input
                  type="text"
                  value={saveTemplateName}
                  onChange={(e) => setSaveTemplateName(e.target.value)}
                  placeholder="Opcional: guardar este mapeo como plantilla (ej. Plantilla Aljarafe)…"
                  className="w-full max-w-md rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSheets([]);
                      setLoadedFileName(null);
                    }}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={readOnly || importing || previewRows.length === 0}
                    onClick={() => void handleCommitImport()}
                    className="rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {importing
                      ? 'Importando…'
                      : `Confirmar e importar ${previewRows.length} registro(s)`}
                  </button>
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
