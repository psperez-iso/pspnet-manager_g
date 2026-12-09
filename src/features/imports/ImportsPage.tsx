import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Network,
  Plus,
  ShieldAlert,
  Sun,
  Upload,
  Wind,
  X,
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
  type ParsedWorkbookSheet,
} from './excelImportService';
import {
  applyInstallationsDiffPlan,
  applyNetworkSmartDiffPlan,
  buildInstallationsDiffPlan,
  buildNetworkSmartDiffPlan,
  detectTemplateKindFromSheet,
  downloadInstallationsTemplateExcel,
  downloadNetworkSmartTemplateExcel,
  type InstallationTemplateKind,
  type SmartDiffPlan,
} from './smartTemplatesService';
import { renderIconBySpec } from '../../components/ui/DeviceIconBadge';
import { generateChallengeCode } from '../../utils/id';
import { normalizeForSearch } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

type ImportSectionMode =
  | 'network_template'
  | 'installations_template'
  | 'wind_turbines';

export const ImportsPage: React.FC = () => {
  const { readOnly } = useAppContext();

  const rawInstallations = useLiveQuery(
    () => installationRepository.listAll(),
    [],
    []
  );

  // Instalaciones ordenadas alfabéticamente por nombre para todos los desplegables
  const installations = useMemo(
    () =>
      [...rawInstallations].sort((a, b) =>
        a.name.localeCompare(b.name, 'es', { numeric: true })
      ),
    [rawInstallations]
  );

  const savedTemplates = useLiveQuery(
    () => db.importTemplates.toArray(),
    [],
    []
  );

  // Modal de descarga de Plantilla de Red (Vacía vs Rellena de una instalación existente)
  const [netDownloadModalOpen, setNetDownloadModalOpen] = useState(false);
  const [netDownloadSourceInstId, setNetDownloadSourceInstId] =
    useState<string>('empty');
  const [downloadingNet, setDownloadingNet] = useState(false);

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

  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [sheets, setSheets] = useState<ParsedWorkbookSheet[]>([]);
  const [selectedSheetIdx, setSelectedSheetIdx] = useState<number>(0);
  const [columnMapping, setColumnMapping] = useState<
    Record<string, CanonicalImportField>
  >({});
  const [saveTemplateName, setSaveTemplateName] = useState('');

  // Ventana emergente de diferencias (Altas / Modificaciones / Eliminaciones + Código aleatorio si hay bajas)
  const [diffModalPlan, setDiffModalPlan] = useState<SmartDiffPlan | null>(
    null
  );
  const [applyDeletionsInDiff, setApplyDeletionsInDiff] = useState(false);
  const [deleteChallengeCode, setDeleteChallengeCode] = useState('');
  const [typedChallengeCode, setTypedChallengeCode] = useState('');

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const effectiveDestinationMode =
    installations.length === 0 ? 'new' : destinationMode;
  const effectiveInstId = targetInstId || installations[0]?.id || '';
  const activeSheet: ParsedWorkbookSheet | undefined = sheets[selectedSheetIdx];

  // Si en modo "Nueva instalación" escribe un nombre que ya existe, la app lo detecta para ofrecer sincronizar sobre esa existente
  const matchedExistingByNewName = useMemo(() => {
    const norm = normalizeForSearch(newInstName);
    if (!norm) return undefined;
    return installations.find((i) => normalizeForSearch(i.name) === norm);
  }, [installations, newInstName]);

  const applyAutoMapping = (
    sheet: ParsedWorkbookSheet,
    sec: ImportSectionMode
  ) => {
    if (sec === 'installations_template') return;
    const targetMode =
      sec === 'wind_turbines' ? 'wind_turbines' : 'network_inventory';
    const map: Record<string, CanonicalImportField> = {};
    for (const h of sheet.headers) {
      map[h] = guessCanonicalFieldFromHeader(h, targetMode);
    }
    setColumnMapping(map);
  };

  const handleDownloadNetworkTemplateConfirm = async () => {
    setDownloadingNet(true);
    try {
      await downloadNetworkSmartTemplateExcel(
        netDownloadSourceInstId === 'empty'
          ? undefined
          : netDownloadSourceInstId
      );
      setNetDownloadModalOpen(false);
    } finally {
      setDownloadingNet(false);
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

      let nextSec: ImportSectionMode = importSection;
      if (detected.family === 'installations') {
        nextSec = 'installations_template';
        setImportSection('installations_template');
        setInstTemplateKind(detected.kind);
      } else if (detected.family === 'turbines') {
        nextSec = 'wind_turbines';
        setImportSection('wind_turbines');
      } else {
        nextSec = 'network_template';
        setImportSection('network_template');
        // Intentar deducir la instalación a partir del nombre del fichero (ej. Plantilla_Red_PE_Saso_Plano_...)
        const cleanFile = normalizeForSearch(
          file.name.replace(/\.(xlsx|xls|csv)$/i, '').replace(/_/g, ' ')
        );
        const foundInst = installations.find(
          (inst) =>
            cleanFile.includes(normalizeForSearch(inst.name)) &&
            normalizeForSearch(inst.name).length >= 3
        );
        if (foundInst) {
          setDestinationMode('existing');
          setTargetInstId(foundInst.id);
        } else if (!newInstName.trim()) {
          setNewInstName(
            file.name
              .replace(/\.(xlsx|xls|csv)$/i, '')
              .replace(/^Plantilla_Red_/i, '')
              .replace(/_\d{4}-\d{2}-\d{2}.*$/, '')
              .replace(/_/g, ' ')
              .trim()
          );
        }
      }

      setLoadedFileName(file.name);
      setSheets(parsedSheets);
      setSelectedSheetIdx(0);
      applyAutoMapping(firstSheet, nextSec);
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

  // Abrir análisis diferencial antes de aplicar Plantilla de Red o Plantilla de Instalaciones
  const handleAnalyzeAndReviewChanges = async () => {
    if (!activeSheet) return;
    setErrorMsg(null);

    try {
      if (importSection === 'installations_template') {
        const plan = await buildInstallationsDiffPlan(
          activeSheet.rows,
          instTemplateKind
        );
        if (
          plan.added.length === 0 &&
          plan.modified.length === 0 &&
          plan.deleted.length === 0
        ) {
          setFeedback(
            'La plantilla coincide al 100 % con las instalaciones actuales: no hay cambios pendientes que aplicar.'
          );
          return;
        }
        const hasDels = plan.deleted.length > 0;
        setApplyDeletionsInDiff(hasDels);
        setDeleteChallengeCode(hasDels ? generateChallengeCode(5) : '');
        setTypedChallengeCode('');
        setDiffModalPlan(plan);
        return;
      }

      if (importSection === 'network_template') {
        const resolvedExistingId =
          effectiveDestinationMode === 'existing'
            ? effectiveInstId
            : matchedExistingByNewName?.id;

        if (!resolvedExistingId && !newInstName.trim()) {
          throw new Error(
            'Indica el nombre de la nueva instalación que deseas crear para cargar la plantilla.'
          );
        }

        const plan = await buildNetworkSmartDiffPlan({
          rows: activeSheet.rows,
          targetInstallationId: resolvedExistingId || undefined,
          newInstallationName: newInstName.trim(),
        });

        if (
          plan.added.length === 0 &&
          plan.modified.length === 0 &&
          plan.deleted.length === 0
        ) {
          setFeedback(
            `Sin diferencias detectadas en «${plan.targetInstallationName}»: todos los equipos e IPs ya coinciden con la plantilla.`
          );
          return;
        }

        // Por defecto conservar equipos que no vengan en una plantilla parcial salvo que haya acción ELIMINAR o el usuario active sincronización de bajas
        setApplyDeletionsInDiff(false);
        setDeleteChallengeCode(generateChallengeCode(5));
        setTypedChallengeCode('');
        setDiffModalPlan(plan);
        return;
      }

      // Modo Aerogeneradores clásico
      setImporting(true);
      let destinationId = effectiveInstId;
      if (effectiveDestinationMode === 'new') {
        if (matchedExistingByNewName) {
          destinationId = matchedExistingByNewName.id;
        } else {
          const created = await installationRepository.create({
            name: newInstName.trim() || 'Nuevo Parque Eólico',
            code: newInstCode.trim() || undefined,
            type: 'wind',
            status: 'in_preparation',
          });
          destinationId = created.installation.id;
        }
      }
      const previewRows = buildImportPreview({
        rows: activeSheet.rows,
        columnMapping,
        mode: 'wind_turbines',
      });
      const res = await commitImportPreviewToDatabase({
        installationId: destinationId,
        mode: 'wind_turbines',
        previewRows,
        templateNameToSave: saveTemplateName,
        columnMapping,
      });
      setSheets([]);
      setLoadedFileName(null);
      setFeedback(
        `Importados correctamente ${res.createdTurbines} aerogeneradores.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo analizar la plantilla.'
      );
    } finally {
      setImporting(false);
    }
  };

  const handleConfirmApplyDiffPlan = async () => {
    if (!diffModalPlan) return;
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
          `Plantilla de Instalaciones aplicada: +${res.created} creadas (En preparación), ~${res.updated} actualizadas, -${res.deleted} eliminadas.`
        );
      } else {
        const res = await applyNetworkSmartDiffPlan({
          plan: diffModalPlan,
          applyDeletions: applyDeletionsInDiff,
          newInstallationType: newInstType,
        });
        setTargetInstId(res.installationId);
        setDestinationMode('existing');
        setFeedback(
          `Plantilla de Red sincronizada en «${diffModalPlan.targetInstallationName}»: +${res.added} añadidos, ~${res.modified} modificados, -${res.deleted} eliminados.`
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

  const turbinePreviewRows =
    activeSheet && importSection === 'wind_turbines'
      ? buildImportPreview({
          rows: activeSheet.rows,
          columnMapping,
          mode: 'wind_turbines',
        })
      : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Importaciones y Plantillas Inteligentes Excel
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Descarga plantillas con desplegables y manual integrado, o vuelve a cargarlas para crear, modificar o eliminar con auditoría previa de diferencias.
          </p>
        </div>

        {/* Tarjetas rápidas de descarga de todas las plantillas oficiales */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <button
            type="button"
            onClick={() => {
              setNetDownloadSourceInstId('empty');
              setNetDownloadModalOpen(true);
            }}
            className="flex items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-left text-xs font-bold text-emerald-900 transition hover:bg-emerald-500/20 dark:text-emerald-200"
          >
            <Download className="h-4 w-4 shrink-0 text-emerald-500" />
            <div>
              <span className="block">Plantilla de Red</span>
              <span className="block text-[10px] font-normal opacity-80">
                Vacía o rellena de un parque
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void downloadInstallationsTemplateExcel('wind')}
            className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 transition hover:border-emerald-500 dark:border-slate-700 dark:bg-[#111921] dark:text-slate-200"
          >
            <Wind className="h-4 w-4 shrink-0 text-emerald-500" />
            <div>
              <span className="block">Instalaciones Eólica</span>
              <span className="block text-[10px] font-normal text-slate-500">
                MW, Aeros, Tecnólogo, Fauna
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void downloadInstallationsTemplateExcel('pv')}
            className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 transition hover:border-amber-500 dark:border-slate-700 dark:bg-[#111921] dark:text-slate-200"
          >
            <Sun className="h-4 w-4 shrink-0 text-amber-500" />
            <div>
              <span className="block">Instalaciones Solar FV</span>
              <span className="block text-[10px] font-normal text-slate-500">
                MW, Nº CTs y Nº Trackers
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              void downloadInstallationsTemplateExcel('substation')
            }
            className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 transition hover:border-purple-500 dark:border-slate-700 dark:bg-[#111921] dark:text-slate-200"
          >
            <span className="shrink-0 text-purple-500">
              {renderIconBySpec('substation_set', 'h-4 w-4')}
            </span>
            <div>
              <span className="block">Instalaciones SET</span>
              <span className="block text-[10px] font-normal text-slate-500">
                Subestaciones (Cabecera SI/NO)
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => downloadSampleExcelTemplate('wind_turbines')}
            className="flex items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 transition hover:border-sky-500 dark:border-slate-700 dark:bg-[#111921] dark:text-slate-200"
          >
            <Download className="h-4 w-4 shrink-0 text-sky-500" />
            <div>
              <span className="block">Plantilla Aeros</span>
              <span className="block text-[10px] font-normal text-slate-500">
                Detalle PLC, SW y Alarmas
              </span>
            </div>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedback}</span>
          </div>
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
        <div className="flex items-center justify-between gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-700 dark:text-red-300">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="underline"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* PASO DE CARGA DE PLANTILLA */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="grid grid-cols-1 gap-4 text-xs md:grid-cols-3">
          <div>
            <label className="block font-bold text-slate-700 dark:text-slate-300">
              1. Tipo de plantilla a cargar *
            </label>
            <select
              value={importSection}
              onChange={(e) => {
                const next = e.target.value as ImportSectionMode;
                setImportSection(next);
                if (activeSheet) applyAutoMapping(activeSheet, next);
              }}
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="network_template">
                Plantilla de Red (Dispositivos, Armarios, IP CORP y Local)
              </option>
              <option value="installations_template">
                Plantilla de Instalaciones (Eólica, Fotovoltaica o SET)
              </option>
              <option value="wind_turbines">
                Plantilla de Aerogeneradores individuales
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
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
                {installations.length > 0 && (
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
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  {installations.map((inst) => (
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
                      className="col-span-2 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                    <select
                      value={newInstType}
                      onChange={(e) =>
                        setNewInstType(e.target.value as InstallationType)
                      }
                      className="rounded-xl border border-slate-300 bg-white px-2 py-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    >
                      {INSTALLATION_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {INSTALLATION_TYPE_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                  {matchedExistingByNewName && (
                    <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                      «{matchedExistingByNewName.name}» ya existe: al continuar se analizarán las diferencias sobre esa instalación.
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
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <FileSpreadsheet className="h-5 w-5 text-emerald-500" />
              <span className="font-bold text-slate-900 dark:text-white">
                {loadedFileName}
              </span>
              <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-800 dark:text-emerald-300">
                {activeSheet.rows.length} fila(s) detectadas en «{activeSheet.sheetName}»
              </span>
            </div>

            {importSection === 'wind_turbines' && savedTemplates.length > 0 && (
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
                        guessCanonicalFieldFromHeader(h, 'wind_turbines');
                    }
                    setColumnMapping(nextMap);
                  }
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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

          {/* Vista previa rápida de las filas del Excel */}
          <div className="max-h-64 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 text-[11px] text-slate-600 uppercase dark:bg-slate-900 dark:text-slate-400">
                <tr>
                  {activeSheet.headers.slice(0, 10).map((h) => (
                    <th key={h} className="px-3 py-2 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {activeSheet.rows.slice(0, 50).map((row, rIdx) => (
                  <tr key={rIdx}>
                    {activeSheet.headers.slice(0, 10).map((h) => (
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

          {importSection === 'wind_turbines' && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {activeSheet.headers.map((h) => (
                <div
                  key={h}
                  className="rounded-xl border border-slate-200 p-2 text-xs dark:border-slate-800"
                >
                  <span className="block truncate font-mono font-bold">
                    {h}
                  </span>
                  <select
                    value={columnMapping[h] ?? 'ignore'}
                    onChange={(e) =>
                      setColumnMapping((prev) => ({
                        ...prev,
                        [h]: e.target.value as CanonicalImportField,
                      }))
                    }
                    className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {(
                      Object.keys(
                        CANONICAL_IMPORT_FIELD_LABELS
                      ) as CanonicalImportField[]
                    ).map((fk) => (
                      <option key={fk} value={fk}>
                        {CANONICAL_IMPORT_FIELD_LABELS[fk]}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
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
                (importSection === 'wind_turbines' &&
                  turbinePreviewRows.length === 0)
              }
              onClick={() => void handleAnalyzeAndReviewChanges()}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <Network className="h-4 w-4" />
              <span>
                {importSection === 'wind_turbines'
                  ? `Importar ${turbinePreviewRows.length} aerogenerador(es)`
                  : 'Analizar diferencias y revisar cambios…'}
              </span>
            </button>
          </div>
        </section>
      )}

      {/* VENTANA EMERGENTE 1: DESCARGAR PLANTILLA DE RED (VACÍA O RELLENA DE UNA INSTALACIÓN) */}
      {netDownloadModalOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#111921]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Descargar Plantilla de Red (.xlsx)
              </h3>
              <button
                type="button"
                onClick={() => setNetDownloadModalOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <p className="text-slate-600 dark:text-slate-300">
                Elige si deseas descargar la plantilla vacía o ya rellena con los equipos e IPs actuales de una instalación de la aplicación:
              </p>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300">
                  Contenido de la plantilla
                </label>
                <select
                  value={netDownloadSourceInstId}
                  onChange={(e) => setNetDownloadSourceInstId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  <option value="empty">
                    — Plantilla de Red vacía (para nuevo parque) —
                  </option>
                  {installations.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name} ({INSTALLATION_TYPE_LABELS[inst.type]})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setNetDownloadModalOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={downloadingNet}
                onClick={() => void handleDownloadNetworkTemplateConfirm()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                <Download className="h-3.5 w-3.5" />
                <span>
                  {downloadingNet ? 'Generando Excel…' : 'Descargar .xlsx'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VENTANA EMERGENTE 2: REVISIÓN DIFERENCIAL (ALTAS, MODIFICACIONES Y ELIMINACIONES CON CÓDIGO RANDOM) */}
      {diffModalPlan && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#111921]">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Confirmar Cambios Detectados en la Plantilla
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Destino:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {diffModalPlan.targetInstallationName}
                  </strong>{' '}
                  {diffModalPlan.domain === 'network' &&
                    (!diffModalPlan.targetInstallationExists
                      ? '(Se creará nueva en estado «En preparación»)'
                      : '(Instalación ya existente en la app)')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDiffModalPlan(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              {/* Resumen numérico */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <span className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Añadidos nuevos
                  </span>
                  <span className="text-xl font-extrabold text-emerald-800 dark:text-emerald-200">
                    +{diffModalPlan.added.length}
                  </span>
                </div>
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3">
                  <span className="block text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                    Modificados
                  </span>
                  <span className="text-xl font-extrabold text-sky-800 dark:text-sky-200">
                    ~{diffModalPlan.modified.length}
                  </span>
                </div>
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3">
                  <span className="block text-[11px] font-semibold text-red-700 dark:text-red-300">
                    Eliminaciones detectadas
                  </span>
                  <span className="text-xl font-extrabold text-red-800 dark:text-red-200">
                    -{diffModalPlan.deleted.length}
                  </span>
                </div>
              </div>

              {/* Opción cuando la instalación ya existe y faltan elementos en el Excel */}
              {diffModalPlan.deleted.length > 0 && (
                <div className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5">
                  <span className="block font-bold text-amber-900 dark:text-amber-200">
                    ¿Cómo deseas tratar los {diffModalPlan.deleted.length} elemento(s) ausentes o marcados para baja?
                  </span>
                  <div className="flex flex-col gap-1.5 sm:flex-row sm:gap-4">
                    <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                      <input
                        type="radio"
                        checked={!applyDeletionsInDiff}
                        onChange={() => setApplyDeletionsInDiff(false)}
                      />
                      <span>
                        Sólo añadir y actualizar (conservar elementos existentes)
                      </span>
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
                        Eliminar también esos {diffModalPlan.deleted.length} elemento(s)
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {/* Detalle línea a línea */}
              <div className="max-h-60 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                {diffModalPlan.added.map((it) => (
                  <div
                    key={it.key}
                    className="flex items-start justify-between gap-2 rounded-lg bg-emerald-500/[0.07] px-2.5 py-1.5"
                  >
                    <div>
                      <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-300">
                        <Plus className="h-3 w-3" /> {it.title}
                      </span>
                      <span className="block text-[11px] text-slate-600 dark:text-slate-300">
                        {it.detail}
                      </span>
                    </div>
                    <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-200">
                      NUEVO
                    </span>
                  </div>
                ))}

                {diffModalPlan.modified.map((it) => (
                  <div
                    key={it.key}
                    className="flex items-start justify-between gap-2 rounded-lg bg-sky-500/[0.07] px-2.5 py-1.5"
                  >
                    <div>
                      <span className="font-bold text-sky-700 dark:text-sky-300">
                        ~ {it.title}
                      </span>
                      <span className="block text-[11px] text-slate-600 dark:text-slate-300">
                        {it.detail}
                      </span>
                    </div>
                    <span className="shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 dark:text-sky-200">
                      MODIFICADO
                    </span>
                  </div>
                ))}

                {diffModalPlan.deleted.map((it) => (
                  <div
                    key={it.key}
                    className={`flex items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 ${
                      applyDeletionsInDiff
                        ? 'bg-red-500/15'
                        : 'bg-slate-100 opacity-60 dark:bg-slate-900'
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

              {/* Código aleatorio obligatorio cuando se van a ejecutar eliminaciones */}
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
                    className="mt-2 w-full max-w-xs rounded-xl border border-red-400 bg-white px-3 py-1.5 font-mono text-xs uppercase dark:bg-slate-950 dark:text-white"
                  />
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDiffModalPlan(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  importing ||
                  (applyDeletionsInDiff &&
                    diffModalPlan.deleted.length > 0 &&
                    typedChallengeCode.trim().toUpperCase() !==
                      deleteChallengeCode)
                }
                onClick={() => void handleConfirmApplyDiffPlan()}
                className="rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                {importing ? 'Aplicando cambios…' : 'Aceptar y Aplicar Cambios'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
