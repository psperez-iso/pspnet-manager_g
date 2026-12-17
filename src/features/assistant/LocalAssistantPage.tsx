import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  Database,
  FileDown,
  FileSpreadsheet,
  HelpCircle,
  Lightbulb,
  MinusCircle,
  Play,
  Plus,
  Search,
  ShieldAlert,
  Stethoscope,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  DiagnosticCheckItem,
  DiagnosticSession,
} from '../../domain/models/entities';
import {
  buildGuidedDiagnosticChecklistForTarget,
  EPISTEMIC_KIND_LABELS,
  executeLocalTechnicalQuery,
  GUIDED_DIAGNOSTIC_PRESETS,
  type EpistemicStatementKind,
  type GuidedDiagnosticPresetKey,
  type LocalAssistantQueryResponse,
} from '../../domain/assistant/localTechnicalAssistantEngine';
import { deviceRepository } from '../../storage/repositories/deviceRepository';
import { diagnosticSessionRepository } from '../../storage/repositories/diagnosticSessionRepository';
import { installationRepository } from '../../storage/repositories/installationRepository';
import {
  exportDiagnosticSessionToExcel,
  exportDiagnosticSessionToPdf,
} from './diagnosticSessionExporter';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { FloatingTopNotice } from '../../components/ui/FloatingTopNotice';
import { formatDateTimeEs } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

const QUICK_SAMPLE_QUERIES: ReadonlyArray<{ label: string; query: string }> = [
  {
    label: 'Auditoría de conflictos IP y gateways',
    query: '¿Qué IPs duplicadas, incoherencias de gateway o pendientes hay?',
  },
  {
    label: 'Matriz NAT y Firewalls',
    query: 'Resumen de traducciones NAT, Firewalls y telecontrol',
  },
  {
    label: 'Equipos sin IP o sin armario',
    query: '¿Qué equipos están sin IP o sin armario asignado?',
  },
  {
    label: 'Aerogeneradores, Avifauna y Quirópteros',
    query: 'Resumen de aerogeneradores, tecnólogos, avifauna y quirópteros',
  },
  {
    label: 'Enlaces sugeridos pendientes',
    query: '¿Qué enlaces están en estado sugerido o pendiente?',
  },
];

function getEpistemicVisualStyle(kind: EpistemicStatementKind): {
  borderCls: string;
  badgeCls: string;
  icon: React.ReactNode;
} {
  switch (kind) {
    case 'registered_data':
      return {
        borderCls: 'border-emerald-500/35 bg-emerald-500/[0.04] dark:bg-[#182230]',
        badgeCls:
          'bg-emerald-500/20 text-emerald-900 dark:text-emerald-200 border-emerald-500/40',
        icon: <Database className="h-4 w-4 text-emerald-500" />,
      };
    case 'calculated_result':
      return {
        borderCls: 'border-sky-500/35 bg-sky-500/[0.04] dark:bg-[#182230]',
        badgeCls:
          'bg-sky-500/20 text-sky-900 dark:text-sky-200 border-sky-500/40',
        icon: <Calculator className="h-4 w-4 text-sky-500" />,
      };
    case 'hypothesis':
      return {
        borderCls: 'border-amber-500/40 bg-amber-500/[0.05] dark:bg-[#182230]',
        badgeCls:
          'bg-amber-500/20 text-amber-950 dark:text-amber-200 border-amber-500/40',
        icon: <Lightbulb className="h-4 w-4 text-amber-500" />,
      };
    case 'recommended_check':
      return {
        borderCls: 'border-purple-500/35 bg-purple-500/[0.04] dark:bg-[#182230]',
        badgeCls:
          'bg-purple-500/20 text-purple-900 dark:text-purple-200 border-purple-500/40',
        icon: <ClipboardCheck className="h-4 w-4 text-purple-500" />,
      };
    case 'not_available':
    default:
      return {
        borderCls:
          'border-slate-300 bg-slate-100/70 dark:border-[#2a3a4e] dark:bg-[#182230]',
        badgeCls:
          'bg-slate-200 text-slate-800 dark:bg-[#212e40] dark:text-slate-200 border-slate-400/40',
        icon: <HelpCircle className="h-4 w-4 text-slate-500 dark:text-slate-400" />,
      };
  }
}

export const LocalAssistantPage: React.FC = () => {
  const { readOnly } = useAppContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlTab = searchParams.get('tab');
  const urlInstId = searchParams.get('installationId') ?? '';
  const urlDeviceId = searchParams.get('deviceId') ?? '';

  const [activeTab, setActiveTab] = useState<'queries' | 'diagnostics'>(() =>
    urlTab === 'diagnostics' || Boolean(urlDeviceId) ? 'diagnostics' : 'queries'
  );

  const installations = useLiveQuery(
    () => installationRepository.listAll(),
    [],
    []
  );
  const allDevices = useLiveQuery(() => deviceRepository.listAll(), [], []);
  const allSessions = useLiveQuery(
    () => diagnosticSessionRepository.listAll(),
    [],
    []
  );

  const [scopedInstallationId, setScopedInstallationId] = useState<string>(
    () => urlInstId || 'all'
  );
  const [queryInput, setQueryInput] = useState<string>('');
  const [queryHistory, setQueryHistory] = useState<
    LocalAssistantQueryResponse[]
  >([]);
  const [runningQuery, setRunningQuery] = useState(false);

  const [diagInstallationId, setDiagInstallationId] = useState<string>(
    () => urlInstId || ''
  );
  const [diagDeviceId, setDiagDeviceId] = useState<string>(() => urlDeviceId);
  const [diagPresetKey, setDiagPresetKey] =
    useState<GuidedDiagnosticPresetKey>('no_corporate_nat_reachability');
  const [diagSymptomInput, setDiagSymptomInput] = useState<string>('');
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [creatingSession, setCreatingSession] = useState(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [resolutionDraft, setResolutionDraft] = useState<string>('');
  const [sessionToDelete, setSessionToDelete] =
    useState<DiagnosticSession | null>(null);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (urlInstId && installations.some((i) => i.id === urlInstId)) {
      setScopedInstallationId(urlInstId);
      setDiagInstallationId(urlInstId);
    } else if (!diagInstallationId && installations[0]) {
      setDiagInstallationId(installations[0].id);
    }
  }, [diagInstallationId, installations, urlInstId]);

  useEffect(() => {
    if (urlDeviceId) {
      setDiagDeviceId(urlDeviceId);
      setActiveTab('diagnostics');
    }
  }, [urlDeviceId]);

  const devicesForSelectedDiagPark = useMemo(() => {
    return allDevices
      .filter(
        (d) =>
          d.installationId === diagInstallationId &&
          d.role !== 'device_cluster' &&
          !d.isHidden
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
  }, [allDevices, diagInstallationId]);

  const activeSession = useMemo(() => {
    if (selectedSessionId) {
      const found = allSessions.find((s) => s.id === selectedSessionId);
      if (found) return found;
    }
    return allSessions[0] ?? null;
  }, [allSessions, selectedSessionId]);

  useEffect(() => {
    if (!activeSession) return;
    const drafts: Record<string, string> = {};
    for (const chk of activeSession.checks) {
      drafts[chk.id] = chk.notes ?? '';
    }
    setNoteDrafts(drafts);
    setResolutionDraft(activeSession.resolutionSummary ?? '');
  }, [activeSession]);

  const instMap = useMemo(
    () => new Map(installations.map((i) => [i.id, i])),
    [installations]
  );
  const devMap = useMemo(
    () => new Map(allDevices.map((d) => [d.id, d])),
    [allDevices]
  );

  const runAssistantQuery = async (explicitText?: string) => {
    const q = (explicitText ?? queryInput).trim();
    if (!q) return;
    setRunningQuery(true);
    setErrorMsg(null);
    try {
      const res = await executeLocalTechnicalQuery({
        query: q,
        scopedInstallationId,
      });
      setQueryHistory((prev) => [res, ...prev.slice(0, 9)]);
      if (!explicitText) setQueryInput('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo procesar la consulta.'
      );
    } finally {
      setRunningQuery(false);
    }
  };

  const handleStartGuidedSession = async (params?: {
    installationId?: string;
    deviceId?: string;
    presetKey?: GuidedDiagnosticPresetKey;
    symptom?: string;
  }) => {
    const targetInstId = params?.installationId ?? diagInstallationId;
    if (!targetInstId) {
      setErrorMsg('Selecciona primero una instalación.');
      return;
    }
    if (readOnly) return;

    setCreatingSession(true);
    setErrorMsg(null);
    try {
      const targetDevId =
        params?.deviceId !== undefined ? params.deviceId : diagDeviceId;
      const preset = params?.presetKey ?? diagPresetKey;
      const symptom = params?.symptom ?? diagSymptomInput;

      const plan = await buildGuidedDiagnosticChecklistForTarget({
        installationId: targetInstId,
        deviceId: targetDevId || undefined,
        presetKey: preset,
        symptomText: symptom,
      });

      const created = await diagnosticSessionRepository.create({
        installationId: targetInstId,
        deviceId: targetDevId || undefined,
        symptom: plan.resolvedSymptom,
        checks: plan.checks,
      });

      setSelectedSessionId(created.id);
      setDiagSymptomInput('');
      setActiveTab('diagnostics');
      setSearchParams({ tab: 'diagnostics', installationId: targetInstId });
      setFeedback(
        `Sesión de diagnóstico iniciada (${created.checks.length} comprobaciones generadas sobre IndexedDB).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo crear la sesión de diagnóstico.'
      );
    } finally {
      setCreatingSession(false);
    }
  };

  const handleSetCheckStatus = async (
    session: DiagnosticSession,
    chk: DiagnosticCheckItem,
    nextStatus: DiagnosticCheckItem['status']
  ) => {
    if (readOnly) return;
    await diagnosticSessionRepository.updateCheckStatus({
      sessionId: session.id,
      checkId: chk.id,
      status: nextStatus,
      notes: noteDrafts[chk.id] ?? chk.notes,
    });
  };

  const handleSaveCheckNotes = async (
    session: DiagnosticSession,
    chk: DiagnosticCheckItem
  ) => {
    if (readOnly) return;
    await diagnosticSessionRepository.updateCheckStatus({
      sessionId: session.id,
      checkId: chk.id,
      status: chk.status,
      notes: noteDrafts[chk.id] ?? '',
    });
    setFeedback(`Nota técnica guardada en el paso #${chk.order}.`);
  };

  const handleToggleResolveSession = async (session: DiagnosticSession) => {
    if (readOnly) return;
    const nextState =
      session.sessionStatus === 'resolved' ? 'open' : 'resolved';
    await diagnosticSessionRepository.updateSessionResolution({
      sessionId: session.id,
      sessionStatus: nextState,
      resolutionSummary: resolutionDraft,
    });
    setFeedback(
      nextState === 'resolved'
        ? 'Diagnóstico marcado como Resuelto y documentado en local.'
        : 'Diagnóstico reabierto para continuar comprobaciones.'
    );
  };

  return (
    <div className="space-y-6">
      <FloatingTopNotice
        message={errorMsg ?? feedback}
        variant={errorMsg ? 'error' : 'success'}
        durationMs={errorMsg ? 14000 : 6500}
        onClose={() => {
          if (errorMsg) setErrorMsg(null);
          else setFeedback(null);
        }}
      />

      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="rounded-xl bg-emerald-500/15 p-2 text-emerald-500 ring-1 ring-emerald-500/30">
              <Bot className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Asistente Técnico Local y Diagnóstico Guiado
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Motor determinista local sobre IndexedDB (sin IA externa ni envío de datos). Distingue datos registrados, resultados calculados, hipótesis, comprobaciones recomendadas y no disponibles.
              </p>
            </div>
          </div>
        </div>

        <div className="inline-flex self-start rounded-2xl border border-slate-300 bg-white p-1 text-xs shadow-sm dark:border-[#2a3a4e] dark:bg-[#121a24]">
          <button
            type="button"
            onClick={() => setActiveTab('queries')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 font-bold transition ${
              activeTab === 'queries'
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            <span>Consultas y Auditoría Local</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('diagnostics')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 font-bold transition ${
              activeTab === 'diagnostics'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <Stethoscope className="h-3.5 w-3.5" />
            <span>Diagnóstico Guiado ({allSessions.length})</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-[11px] dark:border-[#223042] dark:bg-[#121a24]">
        <span className="font-extrabold tracking-wider text-slate-500 uppercase dark:text-slate-400">
          Clasificación Epistémica:
        </span>
        {(
          [
            'registered_data',
            'calculated_result',
            'hypothesis',
            'recommended_check',
            'not_available',
          ] as EpistemicStatementKind[]
        ).map((k) => {
          const st = getEpistemicVisualStyle(k);
          return (
            <span
              key={k}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-bold ${st.badgeCls}`}
            >
              {st.icon}
              <span>{EPISTEMIC_KIND_LABELS[k]}</span>
            </span>
          );
        })}
      </div>

      {activeTab === 'queries' && (
        <div className="space-y-5">
          <section className="space-y-4 rounded-2xl border border-emerald-500/35 bg-white p-5 shadow-sm dark:border-emerald-500/25 dark:bg-[#121a24]">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAssistantQuery();
              }}
              className="grid grid-cols-1 gap-3 lg:grid-cols-12"
            >
              <div className="lg:col-span-3">
                <label
                  htmlFor="asst-scope-select"
                  className="block text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400"
                >
                  Ámbito de consulta
                </label>
                <select
                  id="asst-scope-select"
                  value={scopedInstallationId}
                  onChange={(e) => setScopedInstallationId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                >
                  <option value="all">
                    Todas las instalaciones ({installations.length})
                  </option>
                  {installations.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name} {inst.code ? `(${inst.code})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-9">
                <label
                  htmlFor="asst-query-input"
                  className="block text-[11px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400"
                >
                  Pregunta en español (IP, CIDR, equipo, camino entre nodos, conflictos IP, NAT, aerogeneradores…)
                </label>
                <div className="mt-1 flex gap-2">
                  <input
                    id="asst-query-input"
                    type="text"
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                    placeholder="Ej. ¿Quién tiene la IP 10.205.88.10?, Camino entre Firewall y PPC, ¿Qué IPs duplicadas hay?…"
                    className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={runningQuery || !queryInput.trim()}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-sm hover:bg-emerald-400 disabled:opacity-45"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Consultar</span>
                  </button>
                </div>
              </div>
            </form>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200/80 pt-3 text-xs dark:border-[#223042]">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                Consultas rápidas:
              </span>
              {QUICK_SAMPLE_QUERIES.map((sq) => (
                <button
                  key={sq.label}
                  type="button"
                  onClick={() => void runAssistantQuery(sq.query)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-emerald-500 hover:bg-emerald-500/10 dark:border-[#223042] dark:bg-[#182230] dark:text-slate-200"
                >
                  {sq.label}
                </button>
              ))}
            </div>
          </section>

          {queryHistory.length === 0 ? (
            <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs dark:border-[#223042] dark:bg-[#121a24]">
              <Bot className="mx-auto h-9 w-9 text-emerald-500" />
              <h2 className="mt-2.5 text-sm font-bold text-slate-900 dark:text-white">
                Realiza cualquier consulta técnica sobre tu base local IndexedDB
              </h2>
              <p className="mx-auto mt-1 max-w-xl text-slate-500 dark:text-slate-400">
                Puedes buscar una IPv4 exacta, calcular subredes CIDR, consultar el camino explícito entre dos dispositivos (sin inventar enlaces por coincidencia de subred) o auditar colisiones IP y traducciones NAT.
              </p>
            </section>
          ) : (
            <div className="space-y-4">
              {queryHistory.map((ans, idx) => (
                <article
                  key={`${ans.query}-${idx}`}
                  className="space-y-3.5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3 dark:border-[#223042]">
                    <div>
                      <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                        {ans.detectedIntentTitle} · {ans.scopeDescription}
                      </span>
                      <h3 className="mt-0.5 text-sm font-extrabold text-slate-900 dark:text-white">
                        «{ans.query}»
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {ans.suggestedDiagnosticDraft && !readOnly && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleStartGuidedSession({
                              installationId:
                                ans.suggestedDiagnosticDraft!.installationId,
                              deviceId: ans.suggestedDiagnosticDraft!.deviceId,
                              presetKey:
                                ans.suggestedDiagnosticDraft!.presetKey,
                              symptom: ans.suggestedDiagnosticDraft!.symptom,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-sky-500"
                        >
                          <Stethoscope className="h-3.5 w-3.5" />
                          <span>Abrir Diagnóstico Guiado</span>
                        </button>
                      )}

                      {ans.shortcuts.map((sc) => (
                        <Link
                          key={sc.route + sc.label}
                          to={sc.route}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
                        >
                          <span>{sc.label}</span>
                          <ArrowUpRight className="h-3 w-3" />
                        </Link>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    {ans.blocks.map((blk, bIdx) => {
                      const st = getEpistemicVisualStyle(blk.kind);
                      return (
                        <div
                          key={bIdx}
                          className={`rounded-xl border p-3.5 ${st.borderCls}`}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-extrabold ${st.badgeCls}`}
                            >
                              {st.icon}
                              <span>{EPISTEMIC_KIND_LABELS[blk.kind]}</span>
                            </span>
                            <strong className="text-slate-900 dark:text-white">
                              {blk.title}
                            </strong>
                          </div>

                          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700 dark:text-slate-200">
                            {blk.items.map((line, lIdx) => (
                              <li key={lIdx} className="leading-relaxed">
                                {line}
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'diagnostics' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          <div className="space-y-5 xl:col-span-5">
            <section className="space-y-3.5 rounded-2xl border border-sky-500/35 bg-white p-5 shadow-sm dark:bg-[#121a24]">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-3 dark:border-[#223042]">
                <Stethoscope className="h-5 w-5 text-sky-500" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Iniciar Nueva Sesión de Diagnóstico Guiado
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Genera comprobaciones basadas en las IPs, NAT, armarios y enlaces reales registrados.
                  </p>
                </div>
              </div>

              {installations.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Crea o importa primero una instalación para iniciar diagnósticos guiados.
                </p>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleStartGuidedSession();
                  }}
                  className="space-y-3 text-xs"
                >
                  <div>
                    <label
                      htmlFor="diag-inst-select"
                      className="block font-bold text-slate-700 dark:text-slate-300"
                    >
                      Instalación *
                    </label>
                    <select
                      id="diag-inst-select"
                      disabled={readOnly || creatingSession}
                      value={diagInstallationId}
                      onChange={(e) => {
                        setDiagInstallationId(e.target.value);
                        setDiagDeviceId('');
                      }}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                    >
                      {installations.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          {inst.name} {inst.code ? `(${inst.code})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="diag-dev-select"
                      className="block font-bold text-slate-700 dark:text-slate-300"
                    >
                      Dispositivo afectado (opcional)
                    </label>
                    <select
                      id="diag-dev-select"
                      disabled={readOnly || creatingSession}
                      value={diagDeviceId}
                      onChange={(e) => setDiagDeviceId(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                    >
                      <option value="">
                        — Nivel general de toda la instalación —
                      </option>
                      {devicesForSelectedDiagPark.map((dev) => (
                        <option key={dev.id} value={dev.id}>
                          {dev.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="diag-preset-select"
                      className="block font-bold text-slate-700 dark:text-slate-300"
                    >
                      Escenario / Síntoma tipo
                    </label>
                    <select
                      id="diag-preset-select"
                      disabled={readOnly || creatingSession}
                      value={diagPresetKey}
                      onChange={(e) =>
                        setDiagPresetKey(
                          e.target.value as GuidedDiagnosticPresetKey
                        )
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                    >
                      {GUIDED_DIAGNOSTIC_PRESETS.map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                    <span className="mt-1 block text-[10.5px] text-slate-500 dark:text-slate-400">
                      {
                        GUIDED_DIAGNOSTIC_PRESETS.find(
                          (p) => p.key === diagPresetKey
                        )?.description
                      }
                    </span>
                  </div>

                  <div>
                    <label
                      htmlFor="diag-symptom-custom"
                      className="block font-bold text-slate-700 dark:text-slate-300"
                    >
                      Detalle adicional del síntoma (opcional)
                    </label>
                    <input
                      id="diag-symptom-custom"
                      type="text"
                      disabled={readOnly || creatingSession}
                      value={diagSymptomInput}
                      onChange={(e) => setDiagSymptomInput(e.target.value)}
                      placeholder="Ej. No responde IEC-104 tras corte eléctrico en SET…"
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={readOnly || creatingSession || !diagInstallationId}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2.5 font-extrabold text-white shadow-sm hover:bg-sky-500 disabled:opacity-45"
                  >
                    <Plus className="h-4 w-4" />
                    <span>
                      {creatingSession
                        ? 'Generando árbol de comprobaciones…'
                        : 'Crear sesión de diagnóstico'}
                    </span>
                  </button>
                </form>
              )}
            </section>

            <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#223042] dark:bg-[#121a24]">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Sesiones Guardadas en IndexedDB ({allSessions.length})
              </h2>

              {allSessions.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  Aún no hay sesiones de diagnóstico registradas.
                </p>
              ) : (
                <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1 text-xs">
                  {allSessions.map((sess) => {
                    const isSelected = activeSession?.id === sess.id;
                    const inst = instMap.get(sess.installationId);
                    const dev = sess.deviceId
                      ? devMap.get(sess.deviceId)
                      : undefined;
                    const okCnt = sess.checks.filter(
                      (c) => c.status === 'ok'
                    ).length;
                    const failCnt = sess.checks.filter(
                      (c) => c.status === 'failed'
                    ).length;

                    return (
                      <div
                        key={sess.id}
                        className={`flex items-start justify-between gap-2 rounded-xl border p-3 transition ${
                          isSelected
                            ? 'border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/30'
                            : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 dark:border-[#223042] dark:bg-[#182230]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedSessionId(sess.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded px-1.5 py-0.2 text-[9.5px] font-extrabold ${
                                sess.sessionStatus === 'resolved'
                                  ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-amber-500/20 text-amber-900 dark:text-amber-200'
                              }`}
                            >
                              {sess.sessionStatus === 'resolved'
                                ? 'RESUELTO'
                                : 'ABIERTO'}
                            </span>
                            <span className="truncate font-bold text-slate-900 dark:text-white">
                              {inst?.name ?? 'Instalación'}
                              {dev ? ` · ${dev.name}` : ''}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 font-medium text-slate-700 dark:text-slate-300">
                            {sess.symptom}
                          </p>
                          <span className="mt-1 block font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {okCnt}/{sess.checks.length} OK
                            {failCnt > 0 ? ` · ${failCnt} fallo(s)` : ''} ·{' '}
                            {formatDateTimeEs(sess.updatedAt)}
                          </span>
                        </button>

                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => setSessionToDelete(sess)}
                            title="Eliminar sesión"
                            className="rounded-lg p-1 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <div className="xl:col-span-7">
            {!activeSession ? (
              <section className="flex min-h-[380px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-xs dark:border-[#223042] dark:bg-[#121a24]">
                <Stethoscope className="h-10 w-10 text-sky-500" />
                <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
                  Selecciona o inicia una sesión de Diagnóstico Guiado
                </h3>
                <p className="mt-1 max-w-md text-slate-500 dark:text-slate-400">
                  Cada sesión genera un checklist técnico adaptado al equipo e instalación elegidos, guarda tus notas en IndexedDB y permite exportar el informe en Excel o PDF.
                </p>
              </section>
            ) : (
              <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-[#223042] dark:bg-[#121a24]">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-[#223042]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`rounded-lg px-2.5 py-0.5 text-[10.5px] font-extrabold ${
                          activeSession.sessionStatus === 'resolved'
                            ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                            : 'bg-amber-500/20 text-amber-900 dark:text-amber-200'
                        }`}
                      >
                        {activeSession.sessionStatus === 'resolved'
                          ? 'SESIÓN RESUELTA'
                          : 'DIAGNÓSTICO EN CURSO'}
                      </span>
                      <span className="font-bold text-sky-600 dark:text-sky-400">
                        {instMap.get(activeSession.installationId)?.name ??
                          'Instalación'}
                        {activeSession.deviceId &&
                        devMap.get(activeSession.deviceId)
                          ? ` · Equipo: «${devMap.get(activeSession.deviceId)!.name}»`
                          : ' · Nivel Planta'}
                      </span>
                    </div>
                    <h2 className="mt-1 text-base font-extrabold text-slate-900 dark:text-white">
                      {activeSession.symptom}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        void exportDiagnosticSessionToExcel({
                          session: activeSession,
                          installation: instMap.get(
                            activeSession.installationId
                          ),
                          device: activeSession.deviceId
                            ? devMap.get(activeSession.deviceId)
                            : undefined,
                        }).then((fn) =>
                          setFeedback(`Informe Excel exportado: «${fn}».`)
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-3 py-1.5 font-bold text-emerald-900 hover:bg-emerald-500/25 dark:text-emerald-200"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Excel</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const fn = exportDiagnosticSessionToPdf({
                          session: activeSession,
                          installation: instMap.get(
                            activeSession.installationId
                          ),
                          device: activeSession.deviceId
                            ? devMap.get(activeSession.deviceId)
                            : undefined,
                        });
                        setFeedback(`Informe PDF exportado: «${fn}».`);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3 py-1.5 font-bold text-white hover:bg-sky-500"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      <span>PDF</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-3 text-xs">
                  {[...activeSession.checks]
                    .sort((a, b) => a.order - b.order)
                    .map((chk) => {
                      const draftNote = noteDrafts[chk.id] ?? chk.notes ?? '';
                      const noteChanged = draftNote !== (chk.notes ?? '');

                      return (
                        <div
                          key={chk.id}
                          className={`space-y-2.5 rounded-xl border p-3.5 transition ${
                            chk.status === 'ok'
                              ? 'border-emerald-500/35 bg-emerald-500/[0.05] dark:bg-[#182230]'
                              : chk.status === 'failed'
                                ? 'border-red-500/45 bg-red-500/[0.06] dark:bg-[#182230]'
                                : chk.status === 'not_applicable'
                                  ? 'border-slate-200 bg-slate-50 opacity-75 dark:border-[#223042] dark:bg-[#182230]'
                                  : 'border-slate-200 bg-slate-50/70 dark:border-[#223042] dark:bg-[#182230]'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex min-w-0 flex-1 items-start gap-2">
                              <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 font-mono text-[10px] font-bold text-white dark:bg-slate-700">
                                {chk.order}
                              </span>
                              <div>
                                <span className="block font-bold text-slate-900 dark:text-white">
                                  {chk.title}
                                </span>
                                <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
                                  {chk.rationale}
                                </p>
                              </div>
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center gap-1">
                              {(
                                [
                                  {
                                    st: 'ok',
                                    lbl: 'OK',
                                    icon: (
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                    ),
                                    activeCls:
                                      'bg-emerald-500 text-slate-950 border-emerald-500',
                                  },
                                  {
                                    st: 'failed',
                                    lbl: 'Fallo',
                                    icon: <XCircle className="h-3.5 w-3.5" />,
                                    activeCls:
                                      'bg-red-600 text-white border-red-600',
                                  },
                                  {
                                    st: 'not_applicable',
                                    lbl: 'N/A',
                                    icon: (
                                      <MinusCircle className="h-3.5 w-3.5" />
                                    ),
                                    activeCls:
                                      'bg-slate-700 text-white border-slate-700',
                                  },
                                  {
                                    st: 'pending',
                                    lbl: 'Pend.',
                                    icon: (
                                      <AlertTriangle className="h-3.5 w-3.5" />
                                    ),
                                    activeCls:
                                      'bg-amber-500 text-slate-950 border-amber-500',
                                  },
                                ] as const
                              ).map((btn) => {
                                const isCur = chk.status === btn.st;
                                return (
                                  <button
                                    key={btn.st}
                                    type="button"
                                    disabled={readOnly}
                                    onClick={() =>
                                      void handleSetCheckStatus(
                                        activeSession,
                                        chk,
                                        btn.st
                                      )
                                    }
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-bold transition ${
                                      isCur
                                        ? btn.activeCls
                                        : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300'
                                    }`}
                                  >
                                    {btn.icon}
                                    <span>{btn.lbl}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pl-7">
                            <input
                              type="text"
                              disabled={readOnly}
                              value={draftNote}
                              onChange={(e) =>
                                setNoteDrafts((prev) => ({
                                  ...prev,
                                  [chk.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleSaveCheckNotes(activeSession, chk);
                                }
                              }}
                              placeholder="Anotar observación o resultado medido en campo / consola…"
                              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                            />
                            {noteChanged && !readOnly && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleSaveCheckNotes(activeSession, chk)
                                }
                                className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[10.5px] font-bold text-slate-950 hover:bg-emerald-400"
                              >
                                Guardar nota
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>

                <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 text-xs dark:border-[#223042] dark:bg-[#182230]">
                  <label
                    htmlFor="diag-resolution-notes"
                    className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200"
                  >
                    <ShieldAlert className="h-4 w-4 text-emerald-500" />
                    <span>Causa raíz / Conclusión del diagnóstico</span>
                  </label>
                  <textarea
                    id="diag-resolution-notes"
                    rows={2}
                    disabled={readOnly}
                    value={resolutionDraft}
                    onChange={(e) => setResolutionDraft(e.target.value)}
                    placeholder="Ej. Latiguillo SFP dañado en boca ETH 24 del Switch Rack; sustituido y restablecida telemetría…"
                    className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {!readOnly &&
                      resolutionDraft !==
                        (activeSession.resolutionSummary ?? '') && (
                        <button
                          type="button"
                          onClick={async () => {
                            await diagnosticSessionRepository.updateSessionResolution(
                              {
                                sessionId: activeSession.id,
                                sessionStatus:
                                  activeSession.sessionStatus ?? 'open',
                                resolutionSummary: resolutionDraft,
                              }
                            );
                            setFeedback('Conclusiones del diagnóstico guardadas.');
                          }}
                          className="rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-3 py-1.5 font-bold text-emerald-900 dark:text-emerald-200"
                        >
                          Guardar conclusión
                        </button>
                      )}

                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleToggleResolveSession(activeSession)
                        }
                        className={`ml-auto inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-extrabold transition ${
                          activeSession.sessionStatus === 'resolved'
                            ? 'border border-amber-500/50 bg-amber-500/15 text-amber-900 hover:bg-amber-500/25 dark:text-amber-200'
                            : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                        }`}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        <span>
                          {activeSession.sessionStatus === 'resolved'
                            ? 'Reabrir sesión de diagnóstico'
                            : 'Marcar diagnóstico como Resuelto'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={sessionToDelete !== null}
        danger
        title="Eliminar sesión de diagnóstico"
        description={
          sessionToDelete
            ? `¿Seguro que deseas eliminar la sesión «${sessionToDelete.symptom}» de IndexedDB?`
            : ''
        }
        confirmLabel="Sí, eliminar sesión"
        onConfirm={async () => {
          if (!sessionToDelete) return;
          const target = sessionToDelete;
          setSessionToDelete(null);
          await diagnosticSessionRepository.delete(target.id);
          if (selectedSessionId === target.id) {
            setSelectedSessionId('');
          }
          setFeedback('Sesión de diagnóstico eliminada.');
        }}
        onCancel={() => setSessionToDelete(null)}
      />
    </div>
  );
};
