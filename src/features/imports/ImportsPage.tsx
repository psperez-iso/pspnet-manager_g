import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Network,
  Plus,
  Upload,
} from 'lucide-react';
import {
  INSTALLATION_TYPES,
  INSTALLATION_TYPE_LABELS,
  type InstallationType,
} from '../../domain/models/catalogs';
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
import { normalizeForSearch } from '../../utils/sanitize';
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
  const deviceCountsByInst = useLiveQuery(async () => {
    const [devs, tbs] = await Promise.all([
      db.devices.toArray(),
      db.windTurbines.toArray(),
    ]);
    const map = new Map<string, { devs: number; tbs: number }>();
    for (const d of devs) {
      const cur = map.get(d.installationId) ?? { devs: 0, tbs: 0 };
      cur.devs += 1;
      map.set(d.installationId, cur);
    }
    for (const t of tbs) {
      const cur = map.get(t.installationId) ?? { devs: 0, tbs: 0 };
      cur.tbs += 1;
      map.set(t.installationId, cur);
    }
    return map;
  }, [], new Map<string, { devs: number; tbs: number }>());

  const [destinationMode, setDestinationMode] = useState<'existing' | 'new'>(
    'existing'
  );
  const [targetInstId, setTargetInstId] = useState<string>('');
  const [newInstName, setNewInstName] = useState('');
  const [newInstCode, setNewInstCode] = useState('');
  const [newInstType, setNewInstType] = useState<InstallationType>('wind');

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

  const effectiveDestinationMode =
    installations.length === 0 ? 'new' : destinationMode;
  const effectiveInstId = targetInstId || installations[0]?.id || '';
  const activeSheet: ParsedWorkbookSheet | undefined = sheets[selectedSheetIdx];

  // Comprobación en vivo de si la instalación nueva que se está cargando YA EXISTE en la base de datos
  const duplicateExistingInstallation = useMemo(() => {
    if (effectiveDestinationMode !== 'new') return undefined;
    const normName = normalizeForSearch(newInstName);
    const normCode = normalizeForSearch(newInstCode);
    if (!normName && !normCode) return undefined;
    return installations.find((inst) => {
      if (normName && normalizeForSearch(inst.name) === normName) return true;
      if (
        normCode &&
        inst.code &&
        normalizeForSearch(inst.code) === normCode
      ) {
        return true;
      }
      return false;
    });
  }, [effectiveDestinationMode, installations, newInstCode, newInstName]);

  const existingTargetStats =
    effectiveDestinationMode === 'existing' && effectiveInstId
      ? deviceCountsByInst.get(effectiveInstId)
      : undefined;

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
          'El libro seleccionado no contiene pestañas con datos válidos (recuerda rellenar la pestaña de datos, no sólo la de Leyenda).'
        );
      }
      setLoadedFileName(file.name);
      setSheets(parsedSheets);
      setSelectedSheetIdx(0);
      applyAutoMapping(parsedSheets[0], mode);

      // Sugerir nombre de instalación si está vacío en modo "Nueva instalación"
      if (!newInstName.trim()) {
        const cleanBase = file.name.replace(/\.(xlsx|xls|csv)$/i, '').trim();
        setNewInstName(cleanBase);
      }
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

  const previewRows = activeSheet
    ? buildImportPreview({
        rows: activeSheet.rows,
        columnMapping,
        mode,
      })
    : [];

  const handleCommitImport = async () => {
    if (previewRows.length === 0) return;
    setImporting(true);
    setErrorMsg(null);
    try {
      let destinationId = effectiveInstId;

      if (effectiveDestinationMode === 'new') {
        if (!newInstName.trim()) {
          throw new Error(
            'Indica el nombre de la instalación donde cargar los datos.'
          );
        }
        if (duplicateExistingInstallation) {
          throw new Error(
            `La instalación «${duplicateExistingInstallation.name}» ya existe en la aplicación. Selecciónala en «Instalación existente» o usa un nombre distinto.`
          );
        }
        // Toda instalación cargada nace siempre con estado por defecto «En preparación» ('in_preparation')
        const created = await installationRepository.create({
          name: newInstName.trim(),
          code: newInstCode.trim() || undefined,
          type: newInstType,
          status: 'in_preparation',
        });
        destinationId = created.installation.id;
        setTargetInstId(destinationId);
        setDestinationMode('existing');
      }

      if (!destinationId) return;

      const res = await commitImportPreviewToDatabase({
        installationId: destinationId,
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
          ? `Importados correctamente ${res.createdTurbines} aerogeneradores (estado de planta: En preparación).`
          : `Importación completada: ${res.createdDevices} dispositivos, ${res.createdGroups} armarios y ${res.createdIps} direcciones IPv4.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Fallo durante la importación.'
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Importaciones Asistidas Excel / CSV
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Las plantillas incluyen una 2ª pestaña con Leyenda y Manual de uso (ignorada automáticamente al importar).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadSampleExcelTemplate('network_inventory')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#111921] dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5 text-emerald-500" />
            <span>Plantilla Red + Manual (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={() => downloadSampleExcelTemplate('wind_turbines')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#111921] dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5 text-sky-500" />
            <span>Plantilla Aeros + Manual (.xlsx)</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-700 dark:text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Paso 1: Instalación destino (existente o nueva en estado "En preparación" con detección de duplicados) + Archivo */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
          {installations.length > 0 && (
            <button
              type="button"
              onClick={() => setDestinationMode('existing')}
              className={`rounded-xl px-3.5 py-1.5 font-bold transition ${
                effectiveDestinationMode === 'existing'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'border border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              Cargar sobre instalación existente
            </button>
          )}
          <button
            type="button"
            onClick={() => setDestinationMode('new')}
            className={`inline-flex items-center gap-1 rounded-xl px-3.5 py-1.5 font-bold transition ${
              effectiveDestinationMode === 'new'
                ? 'bg-emerald-500 text-slate-950'
                : 'border border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Crear nueva instalación al cargar (Estado: En preparación)</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 text-xs md:grid-cols-3">
          {effectiveDestinationMode === 'existing' ? (
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300">
                1. Instalación destino *
              </label>
              <select
                value={effectiveInstId}
                onChange={(e) => setTargetInstId(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                {installations.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.name}
                  </option>
                ))}
              </select>
              {existingTargetStats &&
                (existingTargetStats.devs > 0 || existingTargetStats.tbs > 0) && (
                  <p className="mt-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    Aviso: Esta instalación ya existe con {existingTargetStats.devs} equipo(s) y {existingTargetStats.tbs} aero(s). Los registros nuevos se añadirán a ella.
                  </p>
                )}
            </div>
          ) : (
            <div className="space-y-2">
              <label className="block font-bold text-slate-700 dark:text-slate-300">
                1. Nueva instalación (por defecto «En preparación») *
              </label>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newInstName}
                  onChange={(e) => setNewInstName(e.target.value)}
                  placeholder="Nombre del parque…"
                  className="col-span-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={newInstCode}
                  onChange={(e) => setNewInstCode(e.target.value)}
                  placeholder="Código"
                  className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>
              <select
                value={newInstType}
                onChange={(e) =>
                  setNewInstType(e.target.value as InstallationType)
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                {INSTALLATION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {INSTALLATION_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>

              {duplicateExistingInstallation && (
                <div className="flex items-start gap-1.5 rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-[11px] font-semibold text-red-700 dark:text-red-300">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Ya existe la instalación «{duplicateExistingInstallation.name}». Cambia el nombre o usa «Cargar sobre instalación existente».
                  </span>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300">
              2. Qué deseas importar *
            </label>
            <select
              value={mode}
              onChange={(e) => {
                const nextMode = e.target.value as ImportTargetMode;
                setMode(nextMode);
                if (activeSheet) applyAutoMapping(activeSheet, nextMode);
              }}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="network_inventory">
                Inventario de Red, Armarios e IPs
              </option>
              <option value="wind_turbines">
                Aerogeneradores (Tecnólogo, Modelo, PLC, SW…)
              </option>
            </select>
          </div>

          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300">
              3. Seleccionar hoja Excel o CSV *
            </label>
            <label className="mt-1.5 flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 shadow-sm hover:bg-emerald-400">
              <Upload className="h-4 w-4" />
              <span>{loadedFileName ?? 'Cargar archivo .xlsx / .csv'}</span>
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

      {activeSheet && (
        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <FileSpreadsheet className="h-5 w-5 text-emerald-500" />
              <span className="font-bold text-slate-900 dark:text-white">
                Archivo: {loadedFileName}
              </span>
              {sheets.length > 1 && (
                <select
                  value={selectedSheetIdx}
                  onChange={(e) => {
                    const idx = Number(e.target.value);
                    setSelectedSheetIdx(idx);
                    applyAutoMapping(sheets[idx], mode);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  {sheets.map((s, idx) => (
                    <option key={s.sheetName} value={idx}>
                      Pestaña: {s.sheetName} ({s.rows.length} filas)
                    </option>
                  ))}
                </select>
              )}
              <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-800 dark:text-emerald-300">
                Cabecera detectada en fila {activeSheet.detectedHeaderRowIndex}
              </span>
            </div>

            {savedTemplates.length > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500">Aplicar plantilla guardada:</span>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const tpl = savedTemplates.find(
                      (t) => t.id === e.target.value
                    );
                    if (tpl) {
                      const nextMap: Record<string, CanonicalImportField> = {};
                      for (const h of activeSheet.headers) {
                        nextMap[h] =
                          (tpl.columnMappings[h] as CanonicalImportField) ??
                          guessCanonicalFieldFromHeader(h, mode);
                      }
                      setColumnMapping(nextMap);
                    }
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  <option value="">Seleccionar…</option>
                  {savedTemplates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Mapeo asistido de columnas ({activeSheet.headers.length})
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {activeSheet.headers.map((h) => {
                const mapped = columnMapping[h] ?? 'ignore';
                return (
                  <div
                    key={h}
                    className={`rounded-xl border p-2.5 text-xs ${
                      mapped !== 'ignore'
                        ? 'border-emerald-500/40 bg-emerald-500/[0.05]'
                        : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900/40'
                    }`}
                  >
                    <span className="block truncate font-mono font-bold text-slate-800 dark:text-slate-200">
                      {h}
                    </span>
                    <select
                      value={mapped}
                      onChange={(e) =>
                        setColumnMapping((prev) => ({
                          ...prev,
                          [h]: e.target.value as CanonicalImportField,
                        }))
                      }
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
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
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Previsualización antes de importar ({previewRows.length} registros válidos)
            </h3>
            {previewRows.length === 0 ? (
              <p className="mt-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                Asigna al menos la columna «Nombre del Dispositivo» (o «Aero: Nº de Máquina») arriba para previsualizar las filas.
              </p>
            ) : (
              <div className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100 text-[11px] text-slate-600 uppercase dark:bg-slate-900 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Fila</th>
                      <th className="px-3 py-2">Elemento principal</th>
                      <th className="px-3 py-2"> Ubicación / Detalle</th>
                      <th className="px-3 py-2">IPs / SW</th>
                      <th className="px-3 py-2">Validación</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {previewRows.slice(0, 80).map((r) => (
                      <tr key={r.rowNumber}>
                        <td className="px-3 py-1.5 font-mono text-slate-400">
                          #{r.rowNumber}
                        </td>
                        <td className="px-3 py-1.5 font-bold text-slate-900 dark:text-white">
                          {r.primaryName}
                        </td>
                        <td className="px-3 py-1.5 text-slate-600 dark:text-slate-300">
                          {r.secondaryDetail || '—'}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-emerald-700 dark:text-emerald-300">
                          {r.ipSummary || '—'}
                        </td>
                        <td className="px-3 py-1.5">
                          {r.warnings.length > 0 ? (
                            <span className="text-amber-600 dark:text-amber-400">
                              {r.warnings.join('; ')}
                            </span>
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400">
                              OK
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs">
              <input
                type="text"
                value={saveTemplateName}
                onChange={(e) => setSaveTemplateName(e.target.value)}
                placeholder="Guardar este mapeo como plantilla (opcional)…"
                className="w-72 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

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
                disabled={
                  readOnly ||
                  importing ||
                  previewRows.length === 0 ||
                  Boolean(duplicateExistingInstallation)
                }
                onClick={() => void handleCommitImport()}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                <Network className="h-4 w-4" />
                <span>
                  {importing
                    ? 'Importando…'
                    : `Confirmar e Importar ${previewRows.length} fila(s)`}
                </span>
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
