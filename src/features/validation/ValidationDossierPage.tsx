import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  BadgeCheck,
  CheckCircle2,
  FileDown,
  FileSpreadsheet,
  GitCompare,
  History,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { ValidationVersion } from '../../domain/models/entities';
import { installationRepository } from '../../storage/repositories/installationRepository';
import {
  compareValidatedVersionWithLive,
  deleteValidatedVersionSnapshot,
  evaluateInstallationValidationChecklist,
  exportInstallationTechnicalDossierExcel,
  exportInstallationTechnicalDossierPdf,
  issueOfficialValidatedVersion,
  listInstallationValidatedVersions,
  restoreOfficialValidatedVersion,
  type SnapshotBundleData,
  type VersionComparisonSummary,
} from './validationDossierService';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { FloatingTopNotice } from '../../components/ui/FloatingTopNotice';
import { InstallationTypeBadge } from '../../components/ui/DeviceIconBadge';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { formatDateTimeEs } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

export const ValidationDossierPage: React.FC = () => {
  const { readOnly, settings } = useAppContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const installations = useLiveQuery(
    () => installationRepository.listAll(),
    [],
    []
  );

  const requestedInstId = searchParams.get('installationId') ?? '';
  const selectedInstId = useMemo(() => {
    if (
      requestedInstId &&
      installations.some((i) => i.id === requestedInstId)
    ) {
      return requestedInstId;
    }
    return installations[0]?.id ?? '';
  }, [installations, requestedInstId]);

  const [versionSummaryInput, setVersionSummaryInput] = useState('');
  const [lockDiagramsOnValidate, setLockDiagramsOnValidate] = useState(true);
  const [issuingVersion, setIssuingVersion] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);

  const [activeComparison, setActiveComparison] =
    useState<VersionComparisonSummary | null>(null);
  const [versionToRestore, setVersionToRestore] =
    useState<ValidationVersion | null>(null);
  const [versionToDelete, setVersionToDelete] =
    useState<ValidationVersion | null>(null);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setActiveComparison(null);
  }, [selectedInstId]);

  const audit = useLiveQuery(
    () =>
      selectedInstId
        ? evaluateInstallationValidationChecklist(selectedInstId)
        : Promise.resolve(null),
    [selectedInstId],
    null
  );

  const versions = useLiveQuery(
    () =>
      selectedInstId
        ? listInstallationValidatedVersions(selectedInstId)
        : Promise.resolve([]),
    [selectedInstId],
    []
  );

  const handleSelectInstallation = (nextId: string) => {
    setSearchParams(nextId ? { installationId: nextId } : {});
  };

  const executeIssueOfficialVersion = async (customSummary?: string) => {
    if (!selectedInstId || readOnly) return;
    setIssuingVersion(true);
    setErrorMsg(null);
    try {
      const created = await issueOfficialValidatedVersion({
        installationId: selectedInstId,
        summaryNote:
          (customSummary ?? versionSummaryInput).trim() ||
          `Validación oficial As-Built (${new Date().toLocaleDateString('es-ES')})`,
        lockAllDiagramModes: lockDiagramsOnValidate,
      });
      setVersionSummaryInput('');
      setActiveComparison(null);
      setFeedback(
        `Versión oficial v${created.versionNumber} aprobada y registrada en estado Validada.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo emitir la versión validada.'
      );
    } finally {
      setIssuingVersion(false);
    }
  };

  const handleIssueOfficialVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeIssueOfficialVersion();
  };

  const handleToggleAcknowledgeItem = async (
    checkKey: string,
    currentlyAcknowledged: boolean
  ) => {
    if (!selectedInstId || readOnly) return;
    await installationRepository.setValidationChecklistItemAcknowledged(
      selectedInstId,
      checkKey,
      !currentlyAcknowledged
    );
    setFeedback(
      !currentlyAcknowledged
        ? 'Punto marcado como comprobado / normal en esta instalación.'
        : 'Marca de comprobación manual retirada.'
    );
  };

  const handleExportExcel = async (sourceVersionId: 'live' | string = 'live') => {
    if (!selectedInstId) return;
    const tag = `xlsx-${sourceVersionId}`;
    setExportingFormat(tag);
    setErrorMsg(null);
    try {
      const fn = await exportInstallationTechnicalDossierExcel({
        installationId: selectedInstId,
        sourceVersionId,
      });
      setFeedback(`Dossier Excel generado: «${fn}».`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al generar el Dossier Excel.'
      );
    } finally {
      setExportingFormat(null);
    }
  };

  const handleExportPdf = async (sourceVersionId: 'live' | string = 'live') => {
    if (!selectedInstId) return;
    const tag = `pdf-${sourceVersionId}`;
    setExportingFormat(tag);
    setErrorMsg(null);
    try {
      const fn = await exportInstallationTechnicalDossierPdf({
        installationId: selectedInstId,
        sourceVersionId,
      });
      setFeedback(`Dossier PDF generado: «${fn}».`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al generar el Dossier PDF.'
      );
    } finally {
      setExportingFormat(null);
    }
  };

  const handleCompareWithLive = async (ver: ValidationVersion) => {
    setErrorMsg(null);
    try {
      if (activeComparison?.versionId === ver.id) {
        setActiveComparison(null);
        return;
      }
      const res = await compareValidatedVersionWithLive(ver.id);
      setActiveComparison(res);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo comparar la versión seleccionada.'
      );
    }
  };

  const getSnapshotCountsText = (ver: ValidationVersion): string => {
    const snap = ver.snapshot as Partial<SnapshotBundleData>;
    const devs = Array.isArray(snap.devices)
      ? snap.devices.filter((d) => d.role !== 'device_cluster').length
      : 0;
    const ips = Array.isArray(snap.ipAddresses) ? snap.ipAddresses.length : 0;
    const conns = Array.isArray(snap.connections) ? snap.connections.length : 0;
    const tbs = Array.isArray(snap.windTurbines) ? snap.windTurbines.length : 0;
    return `${devs} equipos · ${ips} IPs · ${conns} enlaces${tbs > 0 ? ` · ${tbs} aeros` : ''}`;
  };

  const nextVerNumber = (versions[0]?.versionNumber ?? 0) + 1;

  return (
    <div className="space-y-6">
      <FloatingTopNotice
        message={errorMsg ?? feedback}
        variant={errorMsg ? 'error' : 'success'}
        durationMs={errorMsg ? 16000 : 7500}
        onClose={() => {
          if (errorMsg) setErrorMsg(null);
          else setFeedback(null);
        }}
      />

      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Validación Oficial y Control de Versiones
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Checklist automático con aprobación individual de avisos, control de cambios sobre plantas validadas y gestión de versiones oficiales inmutables (v1, v2…).
          </p>
        </div>

        {installations.length > 0 && selectedInstId && (
          <Link
            to={`/exportaciones?installationId=${selectedInstId}`}
            className="inline-flex items-center gap-2 self-start rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-sm hover:bg-emerald-400"
          >
            <Archive className="h-4 w-4" />
            <span>Abrir Exportación Documental de esta planta</span>
          </Link>
        )}
      </div>

      {installations.length === 0 ? (
        <section className="flex min-h-[300px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-slate-800 dark:bg-[#111921]">
          <ShieldCheck className="h-10 w-10 text-emerald-500" />
          <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
            Todavía no hay instalaciones registradas
          </h2>
          <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Crea o importa primero una instalación para ejecutar su auditoría pre-validación y emitir versiones oficiales.
          </p>
          <Link
            to="/instalaciones"
            className="mt-4 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            Ir a Instalaciones
          </Link>
        </section>
      ) : (
        <>
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#111921]">
            <div className="flex min-w-[260px] flex-1 flex-wrap items-center gap-3">
              {audit && (
                <InstallationTypeBadge
                  type={audit.installation.type}
                  typeColors={settings?.installationTypeColors}
                />
              )}
              <div className="min-w-[220px] max-w-md flex-1">
                <label
                  htmlFor="val-inst-select"
                  className="block text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400"
                >
                  Instalación auditada
                </label>
                <select
                  id="val-inst-select"
                  value={selectedInstId}
                  onChange={(e) => handleSelectInstallation(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  {installations.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name} {inst.code ? `(${inst.code})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {audit && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <StatusBadge status={audit.installation.status} />

                {audit.referenceValidatedVersion ? (
                  <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-bold text-emerald-800 dark:text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>
                      Última versión validada: v
                      {audit.referenceValidatedVersion.versionNumber}
                    </span>
                  </span>
                ) : (
                  <span className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                    Sin versión oficial aún
                  </span>
                )}

                <div className="flex items-center gap-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  <span>{audit.counts.devices} eq.</span>
                  <span>·</span>
                  <span>{audit.counts.ips} IPs</span>
                  <span>·</span>
                  <span>{audit.counts.connections} enl.</span>
                  {audit.counts.turbines > 0 && (
                    <>
                      <span>·</span>
                      <span>{audit.counts.turbines} aeros</span>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>

          {audit &&
            audit.referenceValidatedVersion &&
            audit.changesSinceValidatedVersion &&
            !audit.changesSinceValidatedVersion.identicalToLive && (
              <section className="space-y-3 rounded-2xl border border-amber-500/50 bg-amber-500/[0.08] p-5 text-xs shadow-sm">
                <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                  <div className="flex items-start gap-2.5">
                    <span className="rounded-xl bg-amber-500/20 p-2 text-amber-600 dark:text-amber-300">
                      <GitCompare className="h-5 w-5" />
                    </span>
                    <div>
                      <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                        Cambios pendientes de aprobar respecto a la versión validada v
                        {audit.referenceValidatedVersion.versionNumber} (
                        {audit.changesSinceValidatedVersion.totalDifferences}{' '}
                        cambio
                        {audit.changesSinceValidatedVersion.totalDifferences === 1
                          ? ''
                          : 's'}
                        )
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                        Se han realizado modificaciones tras la validación oficial del{' '}
                        {formatDateTimeEs(
                          audit.referenceValidatedVersion.createdAt
                        )}
                        . Revisa el detalle y apruébalos para emitir la nueva versión oficial{' '}
                        <strong>v{nextVerNumber}</strong>:
                      </p>
                    </div>
                  </div>

                  {!readOnly && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setVersionToRestore(audit.referenceValidatedVersion!)
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>
                          Descartar cambios y volver a v
                          {audit.referenceValidatedVersion.versionNumber}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={issuingVersion}
                        onClick={() =>
                          void executeIssueOfficialVersion(
                            versionSummaryInput.trim() ||
                              `Aprobación de cambios sobre v${audit.referenceValidatedVersion!.versionNumber} (${audit.changesSinceValidatedVersion!.lines[0]?.slice(0, 80) ?? 'actualización'})`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 font-extrabold text-slate-950 shadow-sm hover:bg-emerald-400 disabled:opacity-50"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        <span>
                          {issuingVersion
                            ? 'Aprobando…'
                            : `Aprobar cambios y emitir v${nextVerNumber}`}
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                <ul className="list-disc space-y-1 rounded-xl border border-amber-500/35 bg-white/90 py-2.5 pr-4 pl-7 text-xs font-medium text-slate-800 dark:bg-[#111921]/90 dark:text-slate-200">
                  {audit.changesSinceValidatedVersion.lines.map((ln, idx) => (
                    <li key={idx}>{ln}</li>
                  ))}
                </ul>
              </section>
            )}

          {audit && (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
              <div className="space-y-6 xl:col-span-7">
                <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4 dark:border-slate-800">
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck className="h-5 w-5 text-emerald-500" />
                      <div>
                        <h2 className="text-base font-bold text-slate-900 dark:text-white">
                          Checklist Automático Pre-Validación
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Puedes validar individualmente cualquier aviso o error si es normal en esta planta para dejar reflejada su comprobación.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                      <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-emerald-800 dark:text-emerald-300">
                        {audit.okCount} OK
                      </span>
                      {audit.acknowledgedChecksCount > 0 && (
                        <span className="rounded-lg bg-teal-500/15 px-2.5 py-1 text-teal-800 dark:text-teal-300">
                          {audit.acknowledgedChecksCount} Comprobado(s)
                        </span>
                      )}
                      {audit.warningCount > 0 && (
                        <span className="rounded-lg bg-amber-500/15 px-2.5 py-1 text-amber-800 dark:text-amber-300">
                          {audit.warningCount} Aviso(s)
                        </span>
                      )}
                      {audit.errorCount > 0 && (
                        <span className="rounded-lg bg-red-500/15 px-2.5 py-1 text-red-700 dark:text-red-300">
                          {audit.errorCount} Error(es)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 space-y-3 text-xs">
                    {audit.checks.map((chk) => {
                      const blockAckKey = `${chk.id}::__block__`;
                      const isBlockAck = Boolean(chk.blockAcknowledgedAt);

                      return (
                        <div
                          key={chk.id}
                          className={`rounded-xl border p-3.5 ${
                            chk.status === 'ok'
                              ? 'border-emerald-500/30 bg-emerald-500/[0.04]'
                              : chk.status === 'acknowledged'
                                ? 'border-teal-500/40 bg-teal-500/[0.06]'
                                : chk.status === 'warning'
                                  ? 'border-amber-500/40 bg-amber-500/[0.06]'
                                  : 'border-red-500/45 bg-red-500/[0.07]'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex items-start gap-2">
                              {chk.status === 'ok' ? (
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                              ) : chk.status === 'acknowledged' ? (
                                <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-500" />
                              ) : chk.status === 'warning' ? (
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                              ) : (
                                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                              )}
                              <div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    {chk.title}
                                  </span>
                                  {chk.status === 'acknowledged' && (
                                    <span className="rounded-md bg-teal-500/20 px-2 py-0.5 text-[10px] font-extrabold text-teal-800 dark:text-teal-200">
                                      COMPROBADO Y VALIDADO
                                    </span>
                                  )}
                                </div>
                                <span className="mt-0.5 block text-slate-600 dark:text-slate-300">
                                  {chk.summary}
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              {chk.rawStatus !== 'ok' && !readOnly && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleToggleAcknowledgeItem(
                                      blockAckKey,
                                      isBlockAck
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                                    isBlockAck
                                      ? 'border-teal-500/50 bg-teal-500/15 text-teal-900 hover:bg-teal-500/25 dark:text-teal-200'
                                      : 'border-slate-300 bg-white text-slate-700 hover:border-teal-500 hover:text-teal-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                                  }`}
                                >
                                  <BadgeCheck className="h-3.5 w-3.5" />
                                  <span>
                                    {isBlockAck
                                      ? 'Quitar validación de apartado'
                                      : 'Dar apartado por comprobado'}
                                  </span>
                                </button>
                              )}

                              {chk.actionRoute && chk.status !== 'ok' && (
                                <Link
                                  to={chk.actionRoute}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                >
                                  <span>{chk.actionLabel ?? 'Revisar'}</span>
                                  <ArrowUpRight className="h-3 w-3" />
                                </Link>
                              )}
                            </div>
                          </div>

                          {chk.detailEntries.length > 0 && (
                            <div className="mt-2.5 space-y-1.5 border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
                              {chk.detailEntries.map((det) => {
                                const isAck = Boolean(det.acknowledgedAt);
                                return (
                                  <div
                                    key={det.key}
                                    className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                                      isAck
                                        ? 'border-teal-500/35 bg-teal-500/[0.08] text-slate-700 dark:text-slate-200'
                                        : 'border-slate-200/80 bg-white/80 text-slate-800 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200'
                                    }`}
                                  >
                                    <div className="flex min-w-0 flex-1 items-start gap-1.5">
                                      {isAck ? (
                                        <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-500" />
                                      ) : (
                                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                                      )}
                                      <div className="min-w-0">
                                        <span
                                          className={
                                            isAck
                                              ? 'font-medium'
                                              : 'font-semibold'
                                          }
                                        >
                                          {det.text}
                                        </span>
                                        {det.acknowledgedAt && (
                                          <span className="ml-2 inline-block rounded bg-teal-500/20 px-1.5 py-0.2 text-[9.5px] font-bold text-teal-800 dark:text-teal-200">
                                            Comprobado ({formatDateTimeEs(det.acknowledgedAt)})
                                          </span>
                                        )}
                                      </div>
                                    </div>

                                    {!readOnly && !isBlockAck && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleToggleAcknowledgeItem(
                                            det.key,
                                            isAck
                                          )
                                        }
                                        className={`shrink-0 rounded-md border px-2 py-0.5 text-[10.5px] font-bold transition ${
                                          isAck
                                            ? 'border-teal-500/40 bg-white text-teal-800 hover:bg-teal-50 dark:bg-slate-950 dark:text-teal-300'
                                            : 'border-emerald-500/45 bg-emerald-500/10 text-emerald-900 hover:bg-emerald-500/20 dark:text-emerald-200'
                                        }`}
                                      >
                                        {isAck
                                          ? 'Desmarcar'
                                          : 'Validar / Es normal'}
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <form
                    onSubmit={handleIssueOfficialVersion}
                    className="mt-5 space-y-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.05] p-4 text-xs"
                  >
                    <span className="block font-bold text-slate-900 dark:text-white">
                      Emitir Nueva Versión Validada Oficial (v{nextVerNumber}):
                    </span>

                    <div>
                      <label
                        htmlFor="ver-summary-note"
                        className="block font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Nota o motivo de validación
                      </label>
                      <input
                        id="ver-summary-note"
                        type="text"
                        disabled={readOnly || issuingVersion}
                        value={versionSummaryInput}
                        onChange={(e) => setVersionSummaryInput(e.target.value)}
                        placeholder="Ej. Validación As-Built ingeniería de red y direccionamiento IP…"
                        className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    </div>

                    <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        disabled={readOnly || issuingVersion}
                        checked={lockDiagramsOnValidate}
                        onChange={(e) =>
                          setLockDiagramsOnValidate(e.target.checked)
                        }
                        className="h-4 w-4 rounded text-emerald-500"
                      />
                      <Lock className="h-3.5 w-3.5 text-amber-500" />
                      <span>
                        Bloquear también los 3 modos del esquema de red al validar para proteger posiciones
                      </span>
                    </label>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Si posteriormente editas datos maestros, equipos, IPs o enlaces, la planta pasará a «Pendiente de revisión» mostrando arriba los cambios exactos.
                      </span>

                      <button
                        type="submit"
                        disabled={readOnly || issuingVersion}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 shadow-sm hover:bg-emerald-400 disabled:opacity-50"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        <span>
                          {issuingVersion
                            ? 'Emitiendo versión…'
                            : `Validar y emitir v${nextVerNumber}`}
                        </span>
                      </button>
                    </div>
                  </form>
                </section>
              </div>

              <div className="space-y-6 xl:col-span-5">
                <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
                  <div className="flex items-center gap-2.5 border-b border-slate-200 pb-4 dark:border-slate-800">
                    <History className="h-5 w-5 text-sky-500" />
                    <div>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">
                        Versiones Validadas Oficiales ({versions.length})
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Instantáneas completas almacenadas localmente en IndexedDB.
                      </p>
                    </div>
                  </div>

                  {versions.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      Todavía no se ha emitido ninguna versión validada oficial para «{audit.installation.name}».
                    </div>
                  ) : (
                    <div className="mt-4 space-y-3 text-xs">
                      {versions.map((ver) => {
                        const isActive =
                          audit.installation.activeValidatedVersionId === ver.id;
                        const isComparing =
                          activeComparison?.versionId === ver.id;

                        return (
                          <div
                            key={ver.id}
                            className={`space-y-2.5 rounded-xl border p-3.5 transition ${
                              isActive
                                ? 'border-emerald-500/45 bg-emerald-500/[0.06]'
                                : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/50'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="rounded-lg bg-slate-900 px-2 py-0.5 font-mono text-xs font-extrabold text-white dark:bg-slate-800">
                                    v{ver.versionNumber}
                                  </span>
                                  {isActive && (
                                    <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800 dark:text-emerald-300">
                                      VERSIÓN DE REFERENCIA
                                    </span>
                                  )}
                                  <span className="font-mono text-[11px] text-slate-500">
                                    {formatDateTimeEs(ver.createdAt)}
                                  </span>
                                </div>
                                <p className="mt-1 font-semibold text-slate-900 dark:text-white">
                                  {ver.summary}
                                </p>
                                <p className="mt-0.5 font-mono text-[10.5px] text-slate-500 dark:text-slate-400">
                                  {getSnapshotCountsText(ver)}
                                </p>
                              </div>

                              {!isActive && !readOnly && (
                                <button
                                  type="button"
                                  onClick={() => setVersionToDelete(ver)}
                                  title="Eliminar esta instantánea histórica inactiva"
                                  className="rounded-lg p-1 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
                              <button
                                type="button"
                                onClick={() => void handleCompareWithLive(ver)}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                                  isComparing
                                    ? 'border-sky-500 bg-sky-600 text-white'
                                    : 'border-slate-300 bg-white text-slate-700 hover:border-sky-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                                }`}
                              >
                                <GitCompare className="h-3 w-3" />
                                <span>
                                  {isComparing ? 'Ocultar diff' : 'Comparar actual'}
                                </span>
                              </button>

                              <button
                                type="button"
                                disabled={exportingFormat !== null}
                                onClick={() => void handleExportExcel(ver.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300"
                              >
                                <FileSpreadsheet className="h-3 w-3" />
                                <span>Excel v{ver.versionNumber}</span>
                              </button>

                              <button
                                type="button"
                                disabled={exportingFormat !== null}
                                onClick={() => void handleExportPdf(ver.id)}
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-500/20 dark:text-sky-300"
                              >
                                <FileDown className="h-3 w-3" />
                                <span>PDF v{ver.versionNumber}</span>
                              </button>

                              {!readOnly && (
                                <button
                                  type="button"
                                  onClick={() => setVersionToRestore(ver)}
                                  className="ml-auto inline-flex items-center gap-1 rounded-lg border border-amber-500/45 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-500/20 dark:text-amber-300"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  <span>Restaurar v{ver.versionNumber}</span>
                                </button>
                              )}
                            </div>

                            {isComparing && activeComparison && (
                              <div className="rounded-xl border border-sky-500/40 bg-white p-3 text-[11px] dark:bg-slate-950">
                                {activeComparison.identicalToLive ? (
                                  <div className="flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    <span>
                                      El estado actual coincide con la versión v{ver.versionNumber} (0 diferencias).
                                    </span>
                                  </div>
                                ) : (
                                  <div className="space-y-1.5">
                                    <span className="block font-bold text-sky-900 dark:text-sky-200">
                                      Cambios registrados respecto a v{ver.versionNumber} ({activeComparison.totalDifferences}):
                                    </span>
                                    <ul className="list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                                      {activeComparison.lines.map((ln, idx) => (
                                        <li key={idx}>{ln}</li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={versionToRestore !== null}
        title={
          versionToRestore
            ? `Restaurar versión oficial v${versionToRestore.versionNumber}`
            : ''
        }
        description={
          versionToRestore
            ? `¿Deseas devolver esta instalación exactamente al estado de su versión oficial v${versionToRestore.versionNumber} (${formatDateTimeEs(versionToRestore.createdAt)})? Se guardará antes un punto automático en «Deshacer cambio».`
            : ''
        }
        confirmLabel="Sí, restaurar versión"
        onConfirm={async () => {
          if (!versionToRestore) return;
          const target = versionToRestore;
          setVersionToRestore(null);
          try {
            await restoreOfficialValidatedVersion(target.id);
            setActiveComparison(null);
            setFeedback(
              `Instalación restaurada a la versión oficial v${target.versionNumber}.`
            );
          } catch (err) {
            setErrorMsg(
              err instanceof Error
                ? err.message
                : 'No se pudo restaurar la versión.'
            );
          }
        }}
        onCancel={() => setVersionToRestore(null)}
      />

      <ConfirmDialog
        open={versionToDelete !== null}
        danger
        title={
          versionToDelete
            ? `Eliminar instantánea v${versionToDelete.versionNumber}`
            : ''
        }
        description={
          versionToDelete
            ? `¿Estás seguro de eliminar la instantánea histórica v${versionToDelete.versionNumber} de IndexedDB?`
            : ''
        }
        confirmLabel="Sí, eliminar instantánea"
        onConfirm={async () => {
          if (!versionToDelete) return;
          const target = versionToDelete;
          setVersionToDelete(null);
          try {
            await deleteValidatedVersionSnapshot(target.id);
            if (activeComparison?.versionId === target.id) {
              setActiveComparison(null);
            }
            setFeedback(
              `Instantánea histórica v${target.versionNumber} eliminada.`
            );
          } catch (err) {
            setErrorMsg(
              err instanceof Error
                ? err.message
                : 'No se pudo eliminar la instantánea.'
            );
          }
        }}
        onCancel={() => setVersionToDelete(null)}
      />
    </div>
  );
};
