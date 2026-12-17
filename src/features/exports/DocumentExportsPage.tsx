import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Archive,
  BookOpenCheck,
  Cable,
  CheckSquare,
  FileDown,
  FileSpreadsheet,
  Filter,
  Layers,
  Link2,
  Network,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Table,
  Wind,
} from 'lucide-react';
import {
  INSTALLATION_TYPES,
  INSTALLATION_TYPE_LABELS,
  type InstallationType,
} from '../../domain/models/catalogs';
import { installationRepository } from '../../storage/repositories/installationRepository';
import { connectionRepository } from '../../storage/repositories/connectionRepository';
import {
  downloadMasterDocumentationPackageZip,
  downloadSingleExportDocument,
  type BatchExportProgressInfo,
  type ExcelExportStyleMode,
  type ExportDocumentCardId,
} from './documentExportEngine';
import { FloatingTopNotice } from '../../components/ui/FloatingTopNotice';
import { renderIconBySpec } from '../../components/ui/DeviceIconBadge';

type ScopeSelectionMode = 'all' | 'single' | 'custom';

interface ExportCardMetadata {
  id: ExportDocumentCardId;
  title: string;
  description: string;
  supportsXlsx: boolean;
  supportsPdf: boolean;
  accentBorder: string;
  icon: React.ReactNode;
}

export const DocumentExportsPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const installations = useLiveQuery(
    () => installationRepository.listAll(),
    [],
    []
  );

  const urlInstallationId = searchParams.get('installationId') ?? '';

  const [scopeMode, setScopeMode] = useState<ScopeSelectionMode>(() =>
    urlInstallationId ? 'single' : 'all'
  );
  const [singleInstallationId, setSingleInstallationId] = useState<string>(
    urlInstallationId
  );
  const [includeInterconnectedGroup, setIncludeInterconnectedGroup] =
    useState<boolean>(false);
  const [customSelectedIds, setCustomSelectedIds] = useState<Set<string>>(
    new Set()
  );

  // Filtros rápidos para el selector a la carta (por Tipología o por SET de evacuación)
  const [quickTypeFilter, setQuickTypeFilter] = useState<
    InstallationType | 'all'
  >('all');
  const [quickEvacSetFilter, setQuickEvacSetFilter] = useState<string>('all');

  // Conmutador global de estilo de salida Excel
  const [excelStyleMode, setExcelStyleMode] =
    useState<ExcelExportStyleMode>('executive');

  const [busyTaskKey, setBusyTaskKey] = useState<string | null>(null);
  const [exportProgress, setExportProgress] =
    useState<BatchExportProgressInfo | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (
      urlInstallationId &&
      installations.some((i) => i.id === urlInstallationId)
    ) {
      setScopeMode('single');
      setSingleInstallationId(urlInstallationId);
    } else if (!singleInstallationId && installations[0]) {
      setSingleInstallationId(installations[0].id);
    }
  }, [installations, singleInstallationId, urlInstallationId]);

  const interconnectedClusterIds = useLiveQuery(
    async (): Promise<string[]> =>
      singleInstallationId
        ? connectionRepository.getInterconnectedClusterInstallationIds(
            singleInstallationId
          )
        : [],
    [singleInstallationId],
    [] as string[]
  );

  const substationsForFilter = useMemo(
    () => installations.filter((i) => i.type === 'substation'),
    [installations]
  );

  const filteredCandidatesForCustom = useMemo(() => {
    return installations.filter((inst) => {
      if (quickTypeFilter !== 'all' && inst.type !== quickTypeFilter) {
        return false;
      }
      if (quickEvacSetFilter !== 'all') {
        const matchesSet =
          inst.id === quickEvacSetFilter ||
          inst.evacuationSubstationId === quickEvacSetFilter;
        if (!matchesSet) return false;
      }
      return true;
    });
  }, [installations, quickEvacSetFilter, quickTypeFilter]);

  const resolvedTargetIds: string[] | 'all' = useMemo(() => {
    if (scopeMode === 'all') return 'all';
    if (scopeMode === 'single') {
      if (includeInterconnectedGroup && interconnectedClusterIds.length > 1) {
        return interconnectedClusterIds;
      }
      return singleInstallationId ? [singleInstallationId] : [];
    }
    return Array.from(customSelectedIds);
  }, [
    customSelectedIds,
    includeInterconnectedGroup,
    interconnectedClusterIds,
    scopeMode,
    singleInstallationId,
  ]);

  const effectiveSelectedCount =
    resolvedTargetIds === 'all'
      ? installations.length
      : resolvedTargetIds.length;

  const toggleCustomId = (id: string) => {
    setCustomSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFilteredCustom = () => {
    setCustomSelectedIds((prev) => {
      const next = new Set(prev);
      for (const item of filteredCandidatesForCustom) {
        next.add(item.id);
      }
      return next;
    });
  };

  const handleCardDownload = async (
    cardId: ExportDocumentCardId,
    format: 'xlsx' | 'pdf'
  ) => {
    if (effectiveSelectedCount === 0) {
      setErrorMsg('Selecciona al menos una instalación en la barra de alcance.');
      return;
    }
    const key = `${cardId}-${format}`;
    setBusyTaskKey(key);
    setErrorMsg(null);
    try {
      const fn = await downloadSingleExportDocument({
        cardId,
        format,
        targetInstallationIds: resolvedTargetIds,
        excelStyleMode,
      });
      setFeedback(`Documento generado correctamente: «${fn}».`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo generar el documento solicitado.'
      );
    } finally {
      setBusyTaskKey(null);
    }
  };

  const handleMasterZipDownload = async () => {
    if (effectiveSelectedCount === 0) {
      setErrorMsg('Selecciona al menos una instalación para generar el paquete ZIP.');
      return;
    }
    setBusyTaskKey('master-zip');
    setErrorMsg(null);
    try {
      setExportProgress({
        currentStep: 0,
        totalSteps: Math.max(1, effectiveSelectedCount),
        label: 'Preparando libros Excel y Libro Maestro Consolidado…',
      });
      const res = await downloadMasterDocumentationPackageZip({
        targetInstallationIds: resolvedTargetIds,
        excelStyleMode,
        onProgress: (info) => setExportProgress(info),
      });
      setFeedback(
        `Paquete documental completo descargado: «${res.fileName}» (${res.filesCount} archivos organizados en carpetas).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo empaquetar el archivo .ZIP completo.'
      );
    } finally {
      setBusyTaskKey(null);
      setExportProgress(null);
    }
  };

  const section1Cards: ExportCardMetadata[] = [
    {
      id: 'installations_base',
      title: 'Instalaciones y Parques',
      description:
        'Ficha completa de parques eólicos, fotovoltaicos, SETs de cabecera/evacuación, potencias MW, tecnólogos, CTs/inversores y estado documental.',
      supportsXlsx: true,
      supportsPdf: false,
      accentBorder: 'border-emerald-500/35',
      icon: <Wind className="h-5 w-5 text-emerald-500" />,
    },
    {
      id: 'inventory_ip_base',
      title: 'Inventario de Red y Direccionamiento IP',
      description:
        'Libro con pestañas de equipos y armarios, direccionamiento IPv4 completo (IPs locales/NAT, máscaras, gateways) y subredes CIDR/VLAN.',
      supportsXlsx: true,
      supportsPdf: false,
      accentBorder: 'border-sky-500/35',
      icon: <Server className="h-5 w-5 text-sky-500" />,
    },
    {
      id: 'turbines_base',
      title: 'Parque de Aerogeneradores',
      description:
        'Detalle máquina a máquina con tecnólogo, modelo, autómata PLC, versiones de SW/alarmas y configuración ambiental por aero.',
      supportsXlsx: true,
      supportsPdf: false,
      accentBorder: 'border-amber-500/35',
      icon: (
        <span className="text-amber-500">
          {renderIconBySpec('wind_turbine', 'h-5 w-5')}
        </span>
      ),
    },
    {
      id: 'topology_links_base',
      title: 'Topología y Enlaces de Esquemas',
      description:
        'Inventario de conexiones físicas y lógicas entre bocas/equipos junto con el estado de validación y bloqueo de cada modo de esquema.',
      supportsXlsx: true,
      supportsPdf: false,
      accentBorder: 'border-purple-500/35',
      icon: <Network className="h-5 w-5 text-purple-500" />,
    },
  ];

  const section2Cards: ExportCardMetadata[] = [
    {
      id: 'patching_schedule',
      title: 'Mapa de Cableado y Parcheo (Patching Schedule)',
      description:
        'Listado de campo ordenado armario a armario y boca a boca (Armario Origen ↔ Equipo/Boca ↔ Medio ↔ Boca/Equipo ↔ Armario Destino, Confirmado vs Pendiente).',
      supportsXlsx: true,
      supportsPdf: true,
      accentBorder: 'border-emerald-500/35',
      icon: <Cable className="h-5 w-5 text-emerald-500" />,
    },
    {
      id: 'nat_firewall_matrix',
      title: 'Matriz NAT, Firewalls y Telecontrol',
      description:
        'Cruce específico de IP Local de Planta ↔ IP Corporativa / NAT / VRF ↔ Gateway ↔ Firewall asociado ↔ VLAN y puertos para IT/OT, TSO y Centro de Control.',
      supportsXlsx: true,
      supportsPdf: true,
      accentBorder: 'border-sky-500/35',
      icon: <Shield className="h-5 w-5 text-sky-500" />,
    },
    {
      id: 'environmental_fauna',
      title: 'Vigilancia Ambiental (Avifauna y Quirópteros)',
      description:
        'Informe limpio dedicado exclusivamente a las máquinas con sistemas ambientales activos (modo Automático/Manual y tecnólogos DTBird, Biodiv, Bioseco…) sin exponer IPs.',
      supportsXlsx: true,
      supportsPdf: true,
      accentBorder: 'border-teal-500/35',
      icon: (
        <span className="text-teal-500">
          {renderIconBySpec('bird_avifauna', 'h-5 w-5')}
        </span>
      ),
    },
  ];

  const section3Cards: ExportCardMetadata[] = [
    {
      id: 'as_built_integral_dossier',
      title: 'Dossier Técnico Integral de Planta (As-Built)',
      description:
        'Libro técnico en PDF por instalación con portada ejecutiva, ficha general, tablas completas de armarios/IPs/enlaces/aeros y los planos visuales de sus esquemas en apaisado.',
      supportsXlsx: false,
      supportsPdf: true,
      accentBorder: 'border-indigo-500/40',
      icon: <BookOpenCheck className="h-5 w-5 text-indigo-500" />,
    },
    {
      id: 'health_ip_audit',
      title: 'Auditoría de Salud, Conflictos IP y Pendientes',
      description:
        'Checklist automático de control de calidad antes de cerrar una planta: detecta IPs duplicadas, incoherencias de máscara/gateway, equipos sin IP/armario y enlaces sugeridos.',
      supportsXlsx: true,
      supportsPdf: true,
      accentBorder: 'border-amber-500/40',
      icon: <ShieldAlert className="h-5 w-5 text-amber-500" />,
    },
  ];

  const renderCard = (card: ExportCardMetadata) => {
    const busyXlsx = busyTaskKey === `${card.id}-xlsx`;
    const busyPdf = busyTaskKey === `${card.id}-pdf`;

    return (
      <div
        key={card.id}
        className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-sm transition hover:shadow-md dark:bg-[#121a24] ${card.accentBorder}`}
      >
        <div className="space-y-2.5">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-slate-100 p-2.5 dark:bg-[#182230]">
              {card.icon}
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {card.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {card.description}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3.5 text-xs dark:border-[#223042]">
          {card.supportsXlsx && (
            <button
              type="button"
              disabled={busyTaskKey !== null || effectiveSelectedCount === 0}
              onClick={() => void handleCardDownload(card.id, 'xlsx')}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-3 py-2 font-bold text-emerald-900 transition hover:bg-emerald-500/25 disabled:opacity-45 dark:text-emerald-200"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-500" />
              <span>
                {busyXlsx
                  ? 'Generando…'
                  : `Excel (${excelStyleMode === 'executive' ? 'Ejecutivo' : 'Bruto'})`}
              </span>
            </button>
          )}

          {card.supportsPdf && (
            <button
              type="button"
              disabled={busyTaskKey !== null || effectiveSelectedCount === 0}
              onClick={() => void handleCardDownload(card.id, 'pdf')}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2 font-bold text-white shadow-sm transition hover:bg-sky-500 disabled:opacity-45"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>
                {busyPdf
                  ? 'Generando…'
                  : card.id === 'as_built_integral_dossier' &&
                      effectiveSelectedCount > 1
                    ? `Dossiers PDF (.zip ×${effectiveSelectedCount})`
                    : 'Descargar PDF (.pdf)'}
              </span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <FloatingTopNotice
        message={errorMsg ?? feedback}
        variant={errorMsg ? 'error' : 'success'}
        durationMs={errorMsg ? 14000 : 7500}
        onClose={() => {
          if (errorMsg) setErrorMsg(null);
          else setFeedback(null);
        }}
      />

      {/* Cabecera principal + Enlace rápido a Validación y Versiones */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Exportación Documental
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Centro independiente de entregables técnicos y ejecutivos en Excel (.xlsx), PDF (.pdf) y paquete completo comprimido (.zip) generado 100 % en local.
          </p>
        </div>

        <Link
          to={
            scopeMode === 'single' && singleInstallationId
              ? `/validacion?installationId=${singleInstallationId}`
              : '/validacion'
          }
          className="inline-flex items-center gap-2 self-start rounded-xl border border-purple-500/40 bg-purple-500/10 px-3.5 py-2 text-xs font-bold text-purple-800 hover:bg-purple-500/20 dark:text-purple-200"
        >
          <ShieldCheck className="h-4 w-4 text-purple-500" />
          <span>Ir a Validación Oficial y Versiones (v1, v2…)</span>
        </Link>
      </div>

      {installations.length === 0 ? (
        <section className="flex min-h-[280px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center dark:border-[#223042] dark:bg-[#121a24]">
          <Archive className="h-10 w-10 text-emerald-500" />
          <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
            Sin datos todavía para exportar
          </h2>
          <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Registra o importa instalaciones y dispositivos para habilitar todos los entregables documentales y el paquete completo en .zip.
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
          {/* BARRA SUPERIOR DE CONTROL GLOBAL (ALCANCE FLEXIBLE + ESTILO EXCEL + BOTÓN MAESTRO .ZIP) */}
          <section className="space-y-4 rounded-2xl border border-emerald-500/35 bg-white p-5 shadow-sm dark:border-emerald-500/25 dark:bg-[#121a24]">
            <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-center">
              {/* 1. Selector de Alcance */}
              <div className="space-y-1.5">
                <span className="block text-[11px] font-extrabold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  1. Alcance de instalaciones a exportar ({effectiveSelectedCount}{' '}
                  seleccionada{effectiveSelectedCount === 1 ? '' : 's'})
                </span>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div className="inline-flex rounded-xl border border-slate-300 bg-slate-50 p-0.5 dark:border-[#2a3a4e] dark:bg-[#182230]">
                    <button
                      type="button"
                      onClick={() => setScopeMode('all')}
                      className={`rounded-lg px-3 py-1.5 font-bold transition ${
                        scopeMode === 'all'
                          ? 'bg-emerald-500 text-slate-950 shadow-sm'
                          : 'text-slate-700 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      Todas ({installations.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setScopeMode('single')}
                      className={`rounded-lg px-3 py-1.5 font-bold transition ${
                        scopeMode === 'single'
                          ? 'bg-emerald-500 text-slate-950 shadow-sm'
                          : 'text-slate-700 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      Una instalación
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScopeMode('custom');
                        if (customSelectedIds.size === 0 && singleInstallationId) {
                          setCustomSelectedIds(new Set([singleInstallationId]));
                        }
                      }}
                      className={`rounded-lg px-3 py-1.5 font-bold transition ${
                        scopeMode === 'custom'
                          ? 'bg-emerald-500 text-slate-950 shadow-sm'
                          : 'text-slate-700 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      Varias a la carta ({customSelectedIds.size})
                    </button>
                  </div>

                  {scopeMode === 'single' && (
                    <>
                      <select
                        aria-label="Seleccionar instalación única"
                        value={singleInstallationId}
                        onChange={(e) => {
                          setSingleInstallationId(e.target.value);
                          setIncludeInterconnectedGroup(false);
                        }}
                        className="min-w-[230px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      >
                        {installations.map((inst) => (
                          <option key={inst.id} value={inst.id}>
                            {inst.name} {inst.code ? `(${inst.code})` : ''}
                          </option>
                        ))}
                      </select>

                      {interconnectedClusterIds.length > 1 && (
                        <div className="inline-flex rounded-xl border border-pink-500/40 bg-pink-500/[0.06] p-0.5 dark:bg-[#182230]">
                          <button
                            type="button"
                            onClick={() => setIncludeInterconnectedGroup(false)}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                              !includeInterconnectedGroup
                                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#212e40] dark:text-white'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            Individual
                          </button>
                          <button
                            type="button"
                            onClick={() => setIncludeInterconnectedGroup(true)}
                            title="Exportar conjuntamente todas las plantas que comparten infraestructura de red interconectada con esta instalación"
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                              includeInterconnectedGroup
                                ? 'bg-pink-500 text-white shadow-sm'
                                : 'text-pink-700 dark:text-pink-300'
                            }`}
                          >
                            <Link2 className="h-3 w-3" />
                            <span>
                              Conjunta ({interconnectedClusterIds.length} plantas)
                            </span>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* 2. Conmutador directo Formato Ejecutivo / Reunión vs Formato Bruto / Datos Planos */}
              <div className="space-y-1.5">
                <span className="block text-[11px] font-extrabold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  2. Formato de los libros Excel (.xlsx)
                </span>
                <div className="inline-flex rounded-xl border border-slate-300 bg-slate-50 p-0.5 text-xs dark:border-[#2a3a4e] dark:bg-[#182230]">
                  <button
                    type="button"
                    onClick={() => setExcelStyleMode('executive')}
                    title="Cajetín corporativo, tablas nativas Excel con autofiltros, paneles inmovilizados, autoajuste y semáforos de color"
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
                      excelStyleMode === 'executive'
                        ? 'bg-sky-600 text-white shadow-sm'
                        : 'text-slate-700 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Ejecutivo / Reunión</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExcelStyleMode('raw')}
                    title="Fila 1 estricta sin celdas combinadas ni cabeceras decorativas, ideal para PowerBI, tablas dinámicas o scripts"
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
                      excelStyleMode === 'raw'
                        ? 'bg-slate-800 text-white shadow-sm dark:bg-slate-200 dark:text-slate-950'
                        : 'text-slate-700 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Table className="h-3.5 w-3.5" />
                    <span>Bruto / Datos Planos</span>
                  </button>
                </div>
              </div>

              {/* 3. Botón maestro Descargar Paquete Completo (.zip) */}
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={busyTaskKey !== null || effectiveSelectedCount === 0}
                  onClick={() => void handleMasterZipDownload()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-md transition hover:bg-emerald-400 disabled:opacity-45 xl:w-auto"
                >
                  <Archive className="h-4 w-4" />
                  <span>
                    {busyTaskKey === 'master-zip'
                      ? exportProgress
                        ? `Empaquetando (${exportProgress.currentStep}/${exportProgress.totalSteps})…`
                        : 'Empaquetando archivos (.zip)…'
                      : 'Descargar Paquete Completo (.zip)'}
                  </span>
                </button>
              </div>
            </div>

            {exportProgress && (
              <div className="space-y-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs">
                <div className="flex items-center justify-between font-bold text-emerald-900 dark:text-emerald-200">
                  <span>{exportProgress.label}</span>
                  <span className="font-mono">
                    {exportProgress.currentStep} / {exportProgress.totalSteps}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-[#182230]">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-150"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (exportProgress.currentStep /
                            Math.max(1, exportProgress.totalSteps)) *
                            100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Panel desplegable de selección múltiple a la carta con filtros rápidos por Tipología y SET de evacuación */}
            {scopeMode === 'custom' && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs dark:border-[#223042] dark:bg-[#182230]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 font-bold text-slate-700 dark:text-slate-300">
                      <Filter className="h-3.5 w-3.5 text-emerald-500" />
                      <span>Filtros rápidos de selección:</span>
                    </span>

                    <select
                      aria-label="Filtrar selección por tipología"
                      value={quickTypeFilter}
                      onChange={(e) =>
                        setQuickTypeFilter(
                          e.target.value as InstallationType | 'all'
                        )
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                    >
                      <option value="all">Todas las tipologías</option>
                      {[...INSTALLATION_TYPES]
                        .sort((a, b) =>
                          INSTALLATION_TYPE_LABELS[a].localeCompare(
                            INSTALLATION_TYPE_LABELS[b],
                            'es'
                          )
                        )
                        .map((t) => (
                          <option key={t} value={t}>
                            {INSTALLATION_TYPE_LABELS[t]}
                          </option>
                        ))}
                    </select>

                    {substationsForFilter.length > 0 && (
                      <select
                        aria-label="Filtrar selección por SET de evacuación"
                        value={quickEvacSetFilter}
                        onChange={(e) => setQuickEvacSetFilter(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
                      >
                        <option value="all">Cualquier SET de evacuación</option>
                        {substationsForFilter.map((sub) => (
                          <option key={sub.id} value={sub.id}>
                            Evacúan en: {sub.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={selectAllFilteredCustom}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 font-bold text-emerald-800 hover:bg-emerald-500/25 dark:text-emerald-300"
                    >
                      <CheckSquare className="h-3.5 w-3.5" />
                      <span>
                        Marcar filtradas ({filteredCandidatesForCustom.length})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomSelectedIds(new Set())}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                    >
                      <Square className="h-3.5 w-3.5" />
                      <span>Desmarcar todas</span>
                    </button>
                  </div>
                </div>

                <div className="grid max-h-44 grid-cols-1 gap-1.5 overflow-y-auto pt-1 sm:grid-cols-2 lg:grid-cols-4">
                  {filteredCandidatesForCustom.map((inst) => {
                    const checked = customSelectedIds.has(inst.id);
                    return (
                      <label
                        key={inst.id}
                        className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 transition ${
                          checked
                            ? 'border-emerald-500 bg-emerald-500/15 font-bold text-slate-900 dark:text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-[#223042] dark:bg-[#182230] dark:text-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCustomId(inst.id)}
                          className="h-3.5 w-3.5 rounded text-emerald-500"
                        />
                        <span className="truncate">
                          {inst.name} {inst.code ? `(${inst.code})` : ''}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* 1. SECCIÓN: INVENTARIOS BASE (4 LIBROS EXCEL INDEPENDIENTES) */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-emerald-500" />
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  1. Inventarios Base (Libros Excel independientes)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Exportación separada por dominio técnico en formato{' '}
                  <strong>
                    {excelStyleMode === 'executive'
                      ? 'Ejecutivo / Reunión (tablas nativas filtrables)'
                      : 'Bruto / Datos Planos (fila 1 limpia para BI/scripts)'}
                  </strong>
                  .
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
              {section1Cards.map(renderCard)}
            </div>
          </section>

          {/* 2. SECCIÓN: INGENIERÍA DE CAMPO, CIBERSEGURIDAD Y MEDIOAMBIENTE (EXCEL Y PDF) */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Cable className="h-5 w-5 text-sky-500" />
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  2. Ingeniería de Campo, Ciberseguridad y Medioambiente (Excel y PDF)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Entregables específicos para instaladores en planta, apertura de reglas IT/OT con Centro de Control y seguimientos medioambientales.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {section2Cards.map(renderCard)}
            </div>
          </section>

          {/* 3. SECCIÓN: ENTREGABLES EJECUTIVOS Y CONTROL DE CALIDAD (PDF Y EXCEL) */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <BookOpenCheck className="h-5 w-5 text-indigo-500" />
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  3. Entregables Ejecutivos y Control de Calidad (PDF y Excel)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Dossier As-Built encuadernable con planos de red en apaisado y auditoría automática de conflictos IP y pendientes.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {section3Cards.map(renderCard)}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
