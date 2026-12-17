import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Cable,
  Check,
  CheckCircle2,
  GripVertical,
  History,
  LayoutDashboard,
  Network,
  PieChart,
  RotateCcw,
  Server,
  ShieldCheck,
  Sun,
  Wind,
  X,
} from 'lucide-react';
import {
  DEFAULT_DASHBOARD_WIDGETS,
  DEFAULT_INSTALLATION_TYPE_COLORS,
  INSTALLATION_TYPE_LABELS,
  VALIDATION_STATUS_LABELS,
  type DashboardWidgetId,
  type InstallationType,
  type ValidationStatus,
} from '../../domain/models/catalogs';
import type { Device } from '../../domain/models/entities';
import {
  getRoleDisplayLabel,
  renderIconBySpec,
} from '../../components/ui/DeviceIconBadge';
import { dashboardRepository } from '../../storage/repositories/dashboardRepository';
import { changeLogRepository } from '../../storage/repositories/changeLogRepository';
import { installationRepository } from '../../storage/repositories/installationRepository';
import {
  InventorySummaryModals,
  type InventorySummaryModalKind,
} from '../inventory/InventorySummaryModals';
import { DeviceFormModal } from '../inventory/DeviceFormModal';
import { DeviceAddressingModal } from '../inventory/DeviceAddressingModal';
import {
  FaunaTurbinesModal,
  type FaunaModalKind,
} from './FaunaTurbinesModal';
import { formatDateTimeEs } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

interface WidgetVisualCatalogMeta {
  id: DashboardWidgetId;
  tier: 'kpi' | 'descriptive' | 'system';
  title: string;
  subtitle: string;
  accentClass: string;
  previewKind: 'kpi' | 'bars' | 'donut' | 'list';
}

const WIDGET_CATALOG: WidgetVisualCatalogMeta[] = [
  {
    id: 'kpi_installations',
    tier: 'kpi',
    title: 'Instalaciones',
    subtitle: 'Total plantas y MW nominales',
    accentClass: 'text-emerald-500 bg-emerald-500/15',
    previewKind: 'kpi',
  },
  {
    id: 'kpi_wind_parks',
    tier: 'kpi',
    title: 'Parques Eólicos',
    subtitle: 'Total parques eólicos registrados',
    accentClass: 'text-emerald-500 bg-emerald-500/15',
    previewKind: 'kpi',
  },
  {
    id: 'kpi_pv_parks',
    tier: 'kpi',
    title: 'Parques Fotovoltaicos',
    subtitle: 'Total plantas solares FV',
    accentClass: 'text-amber-500 bg-amber-500/15',
    previewKind: 'kpi',
  },
  {
    id: 'kpi_substations',
    tier: 'kpi',
    title: 'SET (Subestaciones)',
    subtitle: 'Subestaciones de cabecera y evacuación',
    accentClass: 'text-purple-500 bg-purple-500/15',
    previewKind: 'kpi',
  },
  {
    id: 'kpi_devices',
    tier: 'kpi',
    title: 'Dispositivos',
    subtitle: 'Equipos visibles en red',
    accentClass: 'text-sky-500 bg-sky-500/15',
    previewKind: 'kpi',
  },
  {
    id: 'kpi_turbines',
    tier: 'kpi',
    title: 'Aerogeneradores',
    subtitle: 'Total máquinas registradas',
    accentClass: 'text-teal-500 bg-teal-500/15',
    previewKind: 'kpi',
  },
  {
    id: 'kpi_avifauna',
    tier: 'kpi',
    title: 'Avifauna',
    subtitle: 'Aeros con sistema Avifauna',
    accentClass: 'text-sky-500 bg-sky-500/15',
    previewKind: 'kpi',
  },
  {
    id: 'kpi_chiroptera',
    tier: 'kpi',
    title: 'Quirópteros',
    subtitle: 'Aeros con sistema Quirópteros',
    accentClass: 'text-purple-500 bg-purple-500/15',
    previewKind: 'kpi',
  },
  {
    id: 'kpi_diagrams',
    tier: 'kpi',
    title: 'Esquemas',
    subtitle: 'Planos de comunicaciones',
    accentClass: 'text-indigo-500 bg-indigo-500/15',
    previewKind: 'kpi',
  },
  {
    id: 'kpi_validated',
    tier: 'kpi',
    title: 'Validados',
    subtitle: 'Instalaciones validadas',
    accentClass: 'text-amber-500 bg-amber-500/15',
    previewKind: 'kpi',
  },
  {
    id: 'kpi_ips',
    tier: 'kpi',
    title: 'Direcciones IP',
    subtitle: 'Total IPv4 y subredes CIDR',
    accentClass: 'text-emerald-500 bg-emerald-500/15',
    previewKind: 'kpi',
  },
  {
    id: 'chart_installations_by_type',
    tier: 'descriptive',
    title: 'Gráfica: Instalaciones por tecnología',
    subtitle: 'Distribución visual por tipología de planta',
    accentClass: 'text-emerald-500 bg-emerald-500/15',
    previewKind: 'donut',
  },
  {
    id: 'chart_devices_by_role',
    tier: 'descriptive',
    title: 'Gráfica: Dispositivos por tipo',
    subtitle: 'Barras comparativas por rol técnico',
    accentClass: 'text-sky-500 bg-sky-500/15',
    previewKind: 'bars',
  },
  {
    id: 'chart_turbines_by_tech',
    tier: 'descriptive',
    title: 'Gráfica: Aerogeneradores por tecnólogo',
    subtitle: 'Reparto de máquinas (Gamesa, Vestas, Nordex…)',
    accentClass: 'text-teal-500 bg-teal-500/15',
    previewKind: 'bars',
  },
  {
    id: 'card_installations_by_status',
    tier: 'descriptive',
    title: 'Instalaciones por estado documental',
    subtitle: 'En preparación, revisión y validadas',
    accentClass: 'text-amber-500 bg-amber-500/15',
    previewKind: 'list',
  },
  {
    id: 'card_pv_summary',
    tier: 'descriptive',
    title: 'Resumen Fotovoltaico (CTs, Inv., Trackers)',
    subtitle: 'Totales acumulados de campo solar FV',
    accentClass: 'text-yellow-500 bg-yellow-500/15',
    previewKind: 'list',
  },
  {
    id: 'sys_consistency_alerts',
    tier: 'system',
    title: 'Alertas de consistencia técnica',
    subtitle: 'IPs duplicadas, gateways y enlaces pendientes',
    accentClass: 'text-amber-500 bg-amber-500/15',
    previewKind: 'list',
  },
  {
    id: 'sys_recent_activity',
    tier: 'system',
    title: 'Últimas operaciones del sistema',
    subtitle: 'Actividad reciente registrada en local',
    accentClass: 'text-slate-500 bg-slate-500/15',
    previewKind: 'list',
  },
];

const CATALOG_MAP = new Map<DashboardWidgetId, WidgetVisualCatalogMeta>(
  WIDGET_CATALOG.map((w) => [w.id, w])
);

export const DashboardPage: React.FC = () => {
  const { settings, updateVisualPreferences, readOnly } = useAppContext();

  const metrics = useLiveQuery(() => dashboardRepository.getMetrics(), [], null);
  const recentLogs = useLiveQuery(() => changeLogRepository.listRecent(6), [], []);
  const allInstallations = useLiveQuery(
    () => installationRepository.listAll(),
    [],
    []
  );

  const [designerOpen, setDesignerOpen] = useState(false);
  const [draggedWidgetId, setDraggedWidgetId] =
    useState<DashboardWidgetId | null>(null);
  const [dropTargetId, setDropTargetId] = useState<DashboardWidgetId | null>(
    null
  );

  const [summaryModalKind, setSummaryModalKind] =
    useState<InventorySummaryModalKind>(null);
  const [faunaModalKind, setFaunaModalKind] = useState<FaunaModalKind>(null);
  const [editingDevice, setEditingDevice] = useState<Device | null>(null);
  const [addressingDevice, setAddressingDevice] = useState<Device | null>(null);

  const activeWidgetIds: DashboardWidgetId[] =
    settings?.dashboardWidgets && settings.dashboardWidgets.length > 0
      ? settings.dashboardWidgets
      : DEFAULT_DASHBOARD_WIDGETS;

  const activeSet = new Set<DashboardWidgetId>(activeWidgetIds);

  const toggleWidget = (id: DashboardWidgetId) => {
    const next = activeSet.has(id)
      ? activeWidgetIds.filter((w) => w !== id)
      : [...activeWidgetIds, id];
    if (next.length === 0) return;
    void updateVisualPreferences({ dashboardWidgets: next });
  };

  const handleResetDashboardLayout = () => {
    void updateVisualPreferences({
      dashboardWidgets: [...DEFAULT_DASHBOARD_WIDGETS],
    });
  };

  // Drag & Drop entre tarjetas del mismo nivel (autoajusta posiciones en vivo al soltar)
  const handleDropOnWidget = (targetId: DashboardWidgetId) => {
    const srcId = draggedWidgetId;
    setDraggedWidgetId(null);
    setDropTargetId(null);
    if (!srcId || srcId === targetId || readOnly) return;

    const srcMeta = CATALOG_MAP.get(srcId);
    const tgtMeta = CATALOG_MAP.get(targetId);
    if (!srcMeta || !tgtMeta || srcMeta.tier !== tgtMeta.tier) return;

    const list = [...activeWidgetIds];
    const fromIdx = list.indexOf(srcId);
    const toIdx = list.indexOf(targetId);
    if (fromIdx < 0 || toIdx < 0) return;

    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    void updateVisualPreferences({ dashboardWidgets: list });
  };

  const wrapDraggableWidget = (
    id: DashboardWidgetId,
    content: React.ReactNode
  ) => {
    const isHovered = dropTargetId === id && draggedWidgetId !== id;
    return (
      <div
        key={id}
        draggable={!readOnly}
        onDragStart={() => setDraggedWidgetId(id)}
        onDragEnd={() => {
          setDraggedWidgetId(null);
          setDropTargetId(null);
        }}
        onDragOver={(e) => {
          if (readOnly || !draggedWidgetId || draggedWidgetId === id) return;
          if (
            CATALOG_MAP.get(draggedWidgetId)?.tier === CATALOG_MAP.get(id)?.tier
          ) {
            e.preventDefault();
            setDropTargetId(id);
          }
        }}
        onDragLeave={() => {
          if (dropTargetId === id) setDropTargetId(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          handleDropOnWidget(id);
        }}
        className={`group relative transition ${
          isHovered
            ? 'scale-[1.01] rounded-2xl ring-2 ring-emerald-500'
            : ''
        } ${draggedWidgetId === id ? 'opacity-50' : ''}`}
      >
        {!readOnly && (
          <span
            title="Arrastra para reordenar esta tarjeta"
            className="pointer-events-none absolute top-2 right-2 z-10 rounded p-0.5 text-slate-400 opacity-0 transition group-hover:opacity-80"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </span>
        )}
        {content}
      </div>
    );
  };

  // Respetar el orden elegido por el usuario arrastrando dentro de cada nivel estético
  const activeKpis = activeWidgetIds
    .map((id) => CATALOG_MAP.get(id))
    .filter((w): w is WidgetVisualCatalogMeta => Boolean(w && w.tier === 'kpi'));
  const activeDescriptive = activeWidgetIds
    .map((id) => CATALOG_MAP.get(id))
    .filter((w): w is WidgetVisualCatalogMeta =>
      Boolean(w && w.tier === 'descriptive')
    );
  const activeSystem = activeWidgetIds
    .map((id) => CATALOG_MAP.get(id))
    .filter((w): w is WidgetVisualCatalogMeta =>
      Boolean(w && w.tier === 'system')
    );

  const installationTypeEntries = metrics
    ? (Object.entries(metrics.installationsByType) as Array<
        [InstallationType, number]
      >)
    : [];
  const statusEntries = metrics
    ? (Object.entries(metrics.installationsByStatus) as Array<
        [ValidationStatus, number]
      >)
    : [];
  const deviceRoleEntries = metrics
    ? Object.entries(metrics.devicesByRole).sort((a, b) => b[1] - a[1])
    : [];
  const turbineTechEntries = metrics
    ? Object.entries(metrics.turbinesByTechnologist).sort((a, b) => b[1] - a[1])
    : [];

  const windParksCount = metrics?.installationsByType.wind ?? 0;
  const pvParksCount = metrics?.installationsByType.pv ?? 0;
  const substationsCount = metrics?.installationsByType.substation ?? 0;

  const renderKpiCardInner = (id: DashboardWidgetId) => {
    switch (id) {
      case 'kpi_installations':
        return (
          <button
            type="button"
            onClick={() => setSummaryModalKind('installations')}
            className="flex h-full w-full items-start justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-emerald-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <div className="flex items-center gap-1.5">
                <Wind className="h-3.5 w-3.5 text-emerald-500" />
                <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Instalaciones
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.totalInstallations ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {metrics?.totalNominalPowerMw
                  ? `${metrics.totalNominalPowerMw} MW nom. · `
                  : ''}
                {metrics?.totalGroups ?? 0} armarios
              </p>
            </div>
            <div className="rounded-xl bg-emerald-500/15 p-3 text-emerald-600 dark:text-emerald-400">
              <Wind className="h-5 w-5" />
            </div>
          </button>
        );

      case 'kpi_wind_parks': {
        const wCol =
          settings?.installationTypeColors?.wind ??
          DEFAULT_INSTALLATION_TYPE_COLORS.wind;
        return (
          <button
            type="button"
            onClick={() => setSummaryModalKind('wind_parks')}
            className="flex h-full w-full items-start justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-emerald-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <div className="flex items-center gap-1.5" style={{ color: wCol }}>
                {renderIconBySpec('wind_turbine', 'h-3.5 w-3.5')}
                <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Parques Eólicos
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {windParksCount}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {metrics?.totalWindTurbines ?? 0} aeros totales
              </p>
            </div>
            <div
              style={{ backgroundColor: `${wCol}22`, color: wCol }}
              className="rounded-xl p-3"
            >
              {renderIconBySpec('wind_turbine', 'h-5 w-5')}
            </div>
          </button>
        );
      }

      case 'kpi_pv_parks': {
        const pvCol =
          settings?.installationTypeColors?.pv ??
          DEFAULT_INSTALLATION_TYPE_COLORS.pv;
        return (
          <button
            type="button"
            onClick={() => setSummaryModalKind('pv_parks')}
            className="flex h-full w-full items-start justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-amber-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <div className="flex items-center gap-1.5" style={{ color: pvCol }}>
                <Sun className="h-3.5 w-3.5" />
                <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Parques Fotovoltaicos
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {pvParksCount}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {metrics?.pvTotals.cts ?? 0} CTs ·{' '}
                {metrics?.pvTotals.inverters ?? 0} inversores
              </p>
            </div>
            <div
              style={{ backgroundColor: `${pvCol}22`, color: pvCol }}
              className="rounded-xl p-3"
            >
              {renderIconBySpec('solar_panel', 'h-5 w-5')}
            </div>
          </button>
        );
      }

      case 'kpi_substations': {
        const setCol =
          settings?.installationTypeColors?.substation ??
          DEFAULT_INSTALLATION_TYPE_COLORS.substation;
        return (
          <button
            type="button"
            onClick={() => setSummaryModalKind('substations')}
            className="flex h-full w-full items-start justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-purple-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <div
                className="flex items-center gap-1.5"
                style={{ color: setCol }}
              >
                {renderIconBySpec('substation_set', 'h-3.5 w-3.5')}
                <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  SET (Subestaciones)
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {substationsCount}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Cabecera y evacuación
              </p>
            </div>
            <div
              style={{ backgroundColor: `${setCol}22`, color: setCol }}
              className="rounded-xl p-3"
            >
              {renderIconBySpec('substation_set', 'h-5 w-5')}
            </div>
          </button>
        );
      }

      case 'kpi_devices':
        return (
          <button
            type="button"
            onClick={() => setSummaryModalKind('devices')}
            className="flex h-full w-full items-start justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-sky-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <div className="flex items-center gap-1.5">
                <Server className="h-3.5 w-3.5 text-sky-500" />
                <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Dispositivos
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.totalDevices ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {(metrics?.hiddenDevices ?? 0) > 0
                  ? `${metrics?.hiddenDevices} ocultos`
                  : 'Clic para resumen y exportar'}
              </p>
            </div>
            <div className="rounded-xl bg-sky-500/15 p-3 text-sky-600 dark:text-sky-400">
              <Server className="h-5 w-5" />
            </div>
          </button>
        );

      case 'kpi_turbines':
        return (
          <button
            type="button"
            onClick={() => setSummaryModalKind('turbines')}
            className="flex h-full w-full items-start justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-emerald-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <div className="flex items-center gap-1.5 text-emerald-500">
                {renderIconBySpec('wind_turbine', 'h-3.5 w-3.5')}
                <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Aerogeneradores
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.totalWindTurbines ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Máquinas eólicas en inventario
              </p>
            </div>
            <div className="rounded-xl bg-emerald-500/15 p-3 text-emerald-600 dark:text-emerald-400">
              {renderIconBySpec('wind_turbine', 'h-5 w-5')}
            </div>
          </button>
        );

      case 'kpi_avifauna':
        return (
          <button
            type="button"
            onClick={() => setFaunaModalKind('avifauna')}
            className="flex h-full w-full items-start justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-sky-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <div className="flex items-center gap-1.5 text-sky-500">
                {renderIconBySpec('bird_avifauna', 'h-3.5 w-3.5')}
                <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Avifauna
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.avifaunaTurbinesCount ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {metrics?.avifaunaAutoCount ?? 0} auto ·{' '}
                {metrics?.avifaunaManualCount ?? 0} manual
              </p>
            </div>
            <div className="rounded-xl bg-sky-500/15 p-3 text-sky-500">
              {renderIconBySpec('bird_avifauna', 'h-5 w-5')}
            </div>
          </button>
        );

      case 'kpi_chiroptera':
        return (
          <button
            type="button"
            onClick={() => setFaunaModalKind('chiroptera')}
            className="flex h-full w-full items-start justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-purple-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <div className="flex items-center gap-1.5 text-purple-500">
                {renderIconBySpec('bat_chiroptera', 'h-3.5 w-3.5')}
                <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Quirópteros
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.chiropteraTurbinesCount ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Aeros con detección activa
              </p>
            </div>
            <div className="rounded-xl bg-purple-500/15 p-3 text-purple-500">
              {renderIconBySpec('bat_chiroptera', 'h-5 w-5')}
            </div>
          </button>
        );

      case 'kpi_diagrams':
        return (
          <button
            type="button"
            onClick={() => setSummaryModalKind('diagrams')}
            className="flex h-full w-full items-start justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-purple-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <div className="flex items-center gap-1.5">
                <Network className="h-3.5 w-3.5 text-purple-500" />
                <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Esquemas
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.totalDiagrams ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {metrics?.totalConnections ?? 0} enlaces trazados
              </p>
            </div>
            <div className="rounded-xl bg-purple-500/15 p-3 text-purple-600 dark:text-purple-400">
              <Network className="h-5 w-5" />
            </div>
          </button>
        );

      case 'kpi_validated':
        return (
          <button
            type="button"
            onClick={() => setSummaryModalKind('validated')}
            className="flex h-full w-full items-start justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-amber-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-amber-500" />
                <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Validados
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.validatedInstallations ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                De {metrics?.totalInstallations ?? 0} instalaciones
              </p>
            </div>
            <div className="rounded-xl bg-amber-500/15 p-3 text-amber-600 dark:text-amber-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
          </button>
        );

      case 'kpi_ips':
      default:
        return (
          <button
            type="button"
            onClick={() => setSummaryModalKind('ips')}
            className="flex h-full w-full items-start justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left transition hover:border-emerald-500/50 hover:shadow-sm dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div>
              <div className="flex items-center gap-1.5">
                <Cable className="h-3.5 w-3.5 text-emerald-500" />
                <span className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Direcciones IP
                </span>
              </div>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.totalIpAddresses ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {metrics?.totalNetworks ?? 0} subredes CIDR
              </p>
            </div>
            <div className="rounded-xl bg-emerald-500/15 p-3 text-emerald-600 dark:text-emerald-400">
              <Cable className="h-5 w-5" />
            </div>
          </button>
        );
    }
  };

  const renderDescriptiveCardInner = (id: DashboardWidgetId) => {
    switch (id) {
      case 'chart_installations_by_type': {
        const total = Math.max(
          1,
          installationTypeEntries.reduce((s, [, c]) => s + c, 0)
        );
        return (
          <section
            onClick={() => setSummaryModalKind('installations')}
            className="h-full cursor-pointer rounded-2xl border border-slate-200 bg-white p-6 transition hover:border-emerald-500/40 dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div className="flex items-center gap-2">
              <PieChart className="h-5 w-5 text-emerald-500" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Instalaciones por tecnología
              </h2>
            </div>
            {installationTypeEntries.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Sin instalaciones aún.</p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {installationTypeEntries.map(([t, count]) => {
                  const pct = Math.round((count / total) * 100);
                  const col =
                    settings?.installationTypeColors?.[t] ??
                    DEFAULT_INSTALLATION_TYPE_COLORS[t];
                  return (
                    <div key={t} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {INSTALLATION_TYPE_LABELS[t]}
                        </span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#212e40]">
                        <div
                          style={{ width: `${pct}%`, backgroundColor: col }}
                          className="h-full rounded-full transition-all"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      }

      case 'chart_devices_by_role': {
        const maxRole = Math.max(
          1,
          ...deviceRoleEntries.map(([, cnt]) => cnt)
        );
        return (
          <section
            onClick={() => setSummaryModalKind('devices')}
            className="h-full cursor-pointer rounded-2xl border border-slate-200 bg-white p-6 transition hover:border-sky-500/40 dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-sky-500" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Dispositivos visibles por tipo
              </h2>
            </div>
            {deviceRoleEntries.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                Sin dispositivos visibles registrados todavía.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {deviceRoleEntries.slice(0, 7).map(([role, count]) => {
                  const pct = Math.round((count / maxRole) * 100);
                  const roleColor = settings?.roleTextColors?.[role] || '#0ea5e9';
                  return (
                    <div key={role} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span
                          style={
                            settings?.roleTextColors?.[role]
                              ? { color: settings.roleTextColors[role] }
                              : undefined
                          }
                          className="font-medium text-slate-700 dark:text-slate-300"
                        >
                          {getRoleDisplayLabel(
                            role,
                            settings?.roleCustomLabels,
                            settings?.customDeviceTypes
                          )}
                        </span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {count}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#212e40]">
                        <div
                          style={{ width: `${pct}%`, backgroundColor: roleColor }}
                          className="h-full rounded-full"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      }

      case 'chart_turbines_by_tech': {
        const maxTech = Math.max(
          1,
          ...turbineTechEntries.map(([, cnt]) => cnt)
        );
        return (
          <section
            onClick={() => setSummaryModalKind('turbines')}
            className="h-full cursor-pointer rounded-2xl border border-slate-200 bg-white p-6 transition hover:border-emerald-500/40 dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div className="flex items-center gap-2">
              <span className="text-emerald-500">
                {renderIconBySpec('wind_turbine', 'h-5 w-5')}
              </span>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Aerogeneradores por tecnólogo
              </h2>
            </div>
            {turbineTechEntries.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                Sin aerogeneradores cargados todavía.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {turbineTechEntries.map(([tech, cnt]) => (
                  <div key={tech} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {tech}
                      </span>
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {cnt}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#212e40]">
                      <div
                        style={{ width: `${Math.round((cnt / maxTech) * 100)}%` }}
                        className="h-full rounded-full bg-emerald-500"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      }

      case 'card_pv_summary': {
        const pv = metrics?.pvTotals ?? {
          plants: 0,
          cts: 0,
          inverters: 0,
          stringBoxes: 0,
          trackers: 0,
          panels: 0,
        };
        return (
          <section
            onClick={() => setSummaryModalKind('pv_parks')}
            className="h-full cursor-pointer rounded-2xl border border-slate-200 bg-white p-6 transition hover:border-amber-500/40 dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div className="flex items-center gap-2">
              <Sun className="h-5 w-5 text-amber-500" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Resumen de Campo Fotovoltaico ({pv.plants} plantas)
              </h2>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#182230]">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">CTs</span>
                <span className="text-lg font-bold text-slate-900 dark:text-white">
                  {pv.cts}
                </span>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#182230]">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">Inversores</span>
                <span className="text-lg font-bold text-slate-900 dark:text-white">
                  {pv.inverters}
                </span>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#182230]">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">StringBox</span>
                <span className="text-lg font-bold text-slate-900 dark:text-white">
                  {pv.stringBoxes}
                </span>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#182230]">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">Trackers</span>
                <span className="text-lg font-bold text-slate-900 dark:text-white">
                  {pv.trackers}
                </span>
              </div>
              <div className="col-span-2 rounded-xl bg-slate-50 p-3 dark:bg-[#182230]">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">Paneles solares</span>
                <span className="text-lg font-bold text-slate-900 dark:text-white">
                  {pv.panels}
                </span>
              </div>
            </div>
          </section>
        );
      }

      case 'card_installations_by_status':
      default:
        return (
          <section
            onClick={() => setSummaryModalKind('installations')}
            className="h-full cursor-pointer rounded-2xl border border-slate-200 bg-white p-6 transition hover:border-amber-500/40 dark:border-[#223042] dark:bg-[#121a24]"
          >
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-amber-500" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Instalaciones por estado documental
              </h2>
            </div>
            {statusEntries.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Sin datos aún.</p>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {statusEntries.map(([st, count]) => (
                  <div
                    key={st}
                    className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-3 dark:border-[#223042] dark:bg-[#182230]"
                  >
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {VALIDATION_STATUS_LABELS[st]}
                    </span>
                    <span className="text-lg font-bold text-slate-900 dark:text-white">
                      {count}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        );
    }
  };

  const renderSystemCardInner = (id: DashboardWidgetId) => {
    if (id === 'sys_recent_activity') {
      return (
        <section className="h-full rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-sky-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Últimas operaciones registradas
            </h2>
          </div>
          {recentLogs.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Sin actividad reciente.</p>
          ) : (
            <div className="mt-3 space-y-1.5 text-xs">
              {recentLogs.map((l) => (
                <div
                  key={l.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/70 px-3 py-1.5 dark:border-[#223042]"
                >
                  <span className="truncate text-slate-700 dark:text-slate-300">
                    {l.summary}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-slate-400">
                    {formatDateTimeEs(l.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      );
    }

    return (
      <section className="h-full rounded-2xl border border-slate-200 bg-white p-6 dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-center gap-2">
          {(metrics?.duplicateIpsDetected ?? 0) > 0 ||
          (metrics?.incoherentIpsDetected ?? 0) > 0 ||
          (metrics?.pendingConnections ?? 0) > 0 ? (
            <AlertCircle className="h-5 w-5 text-amber-500" />
          ) : (
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
          )}
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Alertas de consistencia técnica
          </h2>
        </div>
        <ul className="mt-4 space-y-2 text-sm text-slate-600 dark:text-slate-400">
          <li>
            Redes CIDR / Direcciones IP registradas:{' '}
            <strong className="text-slate-900 dark:text-white">
              {metrics?.totalNetworks ?? 0} redes · {metrics?.totalIpAddresses ?? 0} IPs ({metrics?.totalInterfaces ?? 0} interfaces)
            </strong>
          </li>
          <li>
            Direcciones IP duplicadas detectadas:{' '}
            <strong className="text-slate-900 dark:text-white">
              {metrics?.duplicateIpsDetected ?? 0}
            </strong>
          </li>
          <li>
            Incoherencias de subred / gateway / VLAN:{' '}
            <strong className="text-slate-900 dark:text-white">
              {metrics?.incoherentIpsDetected ?? 0}
            </strong>
          </li>
          <li>
            Enlaces sugeridos o pendientes de validar:{' '}
            <strong className="text-slate-900 dark:text-white">
              {metrics?.pendingConnections ?? 0}
            </strong>
          </li>
        </ul>
      </section>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Pincha para abrir el resumen o arrastra cualquier tarjeta con el ratón para reordenar tu panel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Botón pequeño «Restaurar» para volver al diseño y orden inicial del Dashboard */}
          <button
            type="button"
            disabled={readOnly}
            onClick={handleResetDashboardLayout}
            title="Restaurar ajuste y orden inicial del Dashboard"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>Restaurar</span>
          </button>

          {/* Icono a la izquierda de Inventario e Instalaciones para editar tarjetas visibles */}
          <button
            type="button"
            disabled={readOnly}
            onClick={() => setDesignerOpen(true)}
            title="Editar y elegir las tarjetas y gráficas del Dashboard"
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            <LayoutDashboard className="h-4 w-4" />
            <span className="hidden sm:inline">Diseñar inicio</span>
          </button>

          <Link
            to="/inventario"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Server className="h-4 w-4 text-sky-500" />
            <span>Ir a Inventario</span>
          </Link>

          <Link
            to="/instalaciones"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-100 dark:border-[#2a3a4e] dark:bg-[#121a24] dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Wind className="h-4 w-4 text-emerald-500" />
            <span>Gestionar instalaciones</span>
          </Link>
        </div>
      </div>

      {/* NIVEL 1 SUPERIOR: Tarjetas numéricas arrastrables con autoajuste */}
      {activeKpis.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {activeKpis.map((w) =>
            wrapDraggableWidget(w.id, renderKpiCardInner(w.id))
          )}
        </div>
      )}

      {/* NIVEL 2 CENTRAL: Gráficas y descriptivas arrastrables */}
      {activeDescriptive.length > 0 && (
        <div
          className={`grid grid-cols-1 gap-4 ${
            activeDescriptive.length === 1 ? 'lg:grid-cols-1' : 'lg:grid-cols-2'
          }`}
        >
          {activeDescriptive.map((w) =>
            wrapDraggableWidget(w.id, renderDescriptiveCardInner(w.id))
          )}
        </div>
      )}

      {/* NIVEL 3 INFERIOR: Tarjetas del sistema arrastrables */}
      {activeSystem.length > 0 && (
        <div
          className={`grid grid-cols-1 gap-4 ${
            activeSystem.length === 1 ? 'lg:grid-cols-1' : 'lg:grid-cols-2'
          }`}
        >
          {activeSystem.map((w) =>
            wrapDraggableWidget(w.id, renderSystemCardInner(w.id))
          )}
        </div>
      )}

      {/* DISEÑADOR VISUAL DEL DASHBOARD */}
      {designerOpen && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 dark:border-[#223042]">
              <div className="flex items-center gap-2.5">
                <LayoutDashboard className="h-5 w-5 text-emerald-500" />
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Diseñar Pantalla de Inicio (Selector Visual de Tarjetas y Gráficas)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Elige qué tarjetas mostrar; luego puedes arrastrarlas directamente con el ratón en el inicio.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetDashboardLayout}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-[#2a3a4e] dark:text-slate-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restaurar diseño</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDesignerOpen(false)}
                  className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="mt-5 space-y-6 text-xs">
              {(
                [
                  ['kpi', '1. Fila Superior — Tarjetas Numéricas KPI'],
                  ['descriptive', '2. Zona Central — Gráficas y Resúmenes Descriptivos'],
                  ['system', '3. Zona Inferior — Consistencia y Sistema'],
                ] as const
              ).map(([tierKey, sectionHeading]) => (
                <div key={tierKey}>
                  <h3 className="mb-2.5 font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                    {sectionHeading}
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {WIDGET_CATALOG.filter((w) => w.tier === tierKey).map(
                      (widget) => {
                        const selected = activeSet.has(widget.id);
                        return (
                          <button
                            key={widget.id}
                            type="button"
                            onClick={() => toggleWidget(widget.id)}
                            className={`flex flex-col justify-between rounded-2xl border p-3.5 text-left transition ${
                              selected
                                ? 'border-emerald-500 bg-emerald-500/[0.08] dark:bg-[#182230] ring-2 ring-emerald-500/30'
                                : 'border-slate-200 bg-slate-50/70 opacity-75 hover:opacity-100 dark:border-[#223042] dark:bg-[#182230]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <span className="block font-bold text-slate-900 dark:text-white">
                                  {widget.title}
                                </span>
                                <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-slate-400">
                                  {widget.subtitle}
                                </span>
                              </div>
                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${
                                  selected
                                    ? 'bg-emerald-500 text-slate-950'
                                    : 'border border-slate-300 dark:border-[#2a3a4e]'
                                }`}
                              >
                                {selected && <Check className="h-3.5 w-3.5" />}
                              </span>
                            </div>

                            <div className="mt-3 rounded-xl border border-slate-200/80 bg-white p-2.5 dark:border-[#223042] dark:bg-[#182230]">
                              {widget.previewKind === 'kpi' && (
                                <div className="flex items-center justify-between">
                                  <div>
                                    <div className="h-2 w-14 rounded bg-slate-200 dark:bg-slate-700" />
                                    <div className="mt-1.5 text-base font-extrabold text-slate-900 dark:text-white">
                                      12
                                    </div>
                                  </div>
                                  <span
                                    className={`rounded-lg p-1.5 ${widget.accentClass}`}
                                  >
                                    {widget.id === 'kpi_avifauna'
                                      ? renderIconBySpec('bird_avifauna', 'h-4 w-4')
                                      : widget.id === 'kpi_chiroptera'
                                        ? renderIconBySpec('bat_chiroptera', 'h-4 w-4')
                                        : widget.id === 'kpi_turbines' ||
                                            widget.id === 'kpi_wind_parks'
                                          ? renderIconBySpec('wind_turbine', 'h-4 w-4')
                                          : widget.id === 'kpi_substations'
                                            ? renderIconBySpec('substation_set', 'h-4 w-4')
                                            : widget.id === 'kpi_pv_parks'
                                              ? renderIconBySpec('solar_panel', 'h-4 w-4')
                                              : <BarChart3 className="h-4 w-4" />}
                                  </span>
                                </div>
                              )}

                              {widget.previewKind === 'bars' && (
                                <div className="space-y-1.5">
                                  <div className="h-2 w-4/5 rounded-full bg-emerald-500/80" />
                                  <div className="h-2 w-3/5 rounded-full bg-sky-500/80" />
                                  <div className="h-2 w-2/5 rounded-full bg-amber-500/80" />
                                </div>
                              )}

                              {widget.previewKind === 'donut' && (
                                <div className="flex items-center gap-3">
                                  <div className="h-8 w-8 rounded-full border-4 border-emerald-500 border-r-amber-500 border-b-sky-500" />
                                  <div className="flex-1 space-y-1">
                                    <div className="h-2 w-full rounded bg-emerald-500/50" />
                                    <div className="h-2 w-2/3 rounded bg-amber-500/50" />
                                  </div>
                                </div>
                              )}

                              {widget.previewKind === 'list' && (
                                <div className="space-y-1">
                                  <div className="flex justify-between">
                                    <span className="h-2 w-20 rounded bg-slate-200 dark:bg-slate-700" />
                                    <span className="h-2 w-6 rounded bg-emerald-500/70" />
                                  </div>
                                  <div className="flex justify-between">
                                    <span className="h-2 w-24 rounded bg-slate-200 dark:bg-slate-700" />
                                    <span className="h-2 w-6 rounded bg-sky-500/70" />
                                  </div>
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 flex justify-end border-t border-slate-200 pt-4 dark:border-[#223042]">
              <button
                type="button"
                onClick={() => setDesignerOpen(false)}
                className="rounded-xl bg-emerald-500 px-5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}

      <InventorySummaryModals
        activeKind={summaryModalKind}
        selectedInstallationId="all"
        readOnly={readOnly}
        onEditDevice={(dev) => setEditingDevice(dev)}
        onEditIps={(dev) => setAddressingDevice(dev)}
        onClose={() => setSummaryModalKind(null)}
      />

      <FaunaTurbinesModal
        kind={faunaModalKind}
        onClose={() => setFaunaModalKind(null)}
      />

      <DeviceFormModal
        open={editingDevice !== null}
        installations={allInstallations}
        defaultInstallationId="all"
        editingDevice={editingDevice}
        readOnly={readOnly}
        onClose={() => setEditingDevice(null)}
        onSaved={() => setEditingDevice(null)}
      />

      <DeviceAddressingModal
        open={addressingDevice !== null}
        device={addressingDevice}
        readOnly={readOnly}
        onClose={() => setAddressingDevice(null)}
        onSwitchDevice={(next) => setAddressingDevice(next)}
      />
    </div>
  );
};
