import React from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  CheckCircle2,
  HardDrive,
  Network,
  Server,
  ShieldCheck,
  Wind,
} from 'lucide-react';
import {
  INSTALLATION_TYPE_LABELS,
  VALIDATION_STATUS_LABELS,
  type DeviceRole,
  type InstallationType,
  type ValidationStatus,
} from '../../domain/models/catalogs';
import { getRoleDisplayLabel } from '../../components/ui/DeviceIconBadge';
import { dashboardRepository } from '../../storage/repositories/dashboardRepository';
import { formatDateTimeEs } from '../../utils/sanitize';
import { useAppContext } from '../../app/AppContext';

export const DashboardPage: React.FC = () => {
  const { settings } = useAppContext();
  const metrics = useLiveQuery(() => dashboardRepository.getMetrics(), [], null);

  const installationTypeEntries = metrics
    ? (Object.entries(metrics.installationsByType) as Array<[InstallationType, number]>)
    : [];

  const statusEntries = metrics
    ? (Object.entries(metrics.installationsByStatus) as Array<[ValidationStatus, number]>)
    : [];

  const deviceRoleEntries = metrics
    ? (Object.entries(metrics.devicesByRole) as Array<[DeviceRole, number]>)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Resumen general de instalaciones renovables, inventario y estado de consistencia
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/inventario"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-[#111921] dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Server className="h-4 w-4 text-sky-500" />
            <span>Ir a Inventario</span>
          </Link>
          <Link
            to="/instalaciones"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-[#111921] dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Wind className="h-4 w-4 text-emerald-500" />
            <span>Gestionar instalaciones</span>
          </Link>
        </div>
      </div>

      {/* Tarjetas KPI principales */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                Instalaciones
              </p>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.totalInstallations ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {metrics?.totalGroups ?? 0} ubicaciones/armarios
              </p>
            </div>
            <div className="rounded-xl bg-emerald-500/15 p-3 text-emerald-600 dark:text-emerald-400">
              <Wind className="h-5 w-5" />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                Dispositivos visibles
              </p>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.totalDevices ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {(metrics?.hiddenDevices ?? 0) > 0
                  ? `${metrics?.hiddenDevices} ocultos conservados`
                  : '0 ocultos'}
              </p>
            </div>
            <div className="rounded-xl bg-sky-500/15 p-3 text-sky-600 dark:text-sky-400">
              <Server className="h-5 w-5" />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                Esquemas
              </p>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.totalDiagrams ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-purple-500/15 p-3 text-purple-600 dark:text-purple-400">
              <Network className="h-5 w-5" />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                Validados
              </p>
              <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white">
                {metrics?.validatedInstallations ?? 0}
              </p>
            </div>
            <div className="rounded-xl bg-amber-500/15 p-3 text-amber-600 dark:text-amber-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
          </div>
        </div>
      </div>

      {/* Desglose por estado y por tipo de dispositivo */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Instalaciones y esquemas por estado
          </h2>
          {statusEntries.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              Sin datos aún. Crea una instalación para iniciar el inventario local.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {statusEntries.map(([status, count]) => (
                <div
                  key={status}
                  className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60"
                >
                  <span className="text-sm text-slate-700 dark:text-slate-300">
                    {VALIDATION_STATUS_LABELS[status]}
                  </span>
                  <span className="text-lg font-bold text-slate-900 dark:text-white">
                    {count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Dispositivos visibles por tipo
          </h2>
          {deviceRoleEntries.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              Sin dispositivos visibles registrados todavía.
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {deviceRoleEntries.map(([role, count]) => (
                <div
                  key={role}
                  className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60"
                >
                  <span
                    style={
                      settings?.roleTextColors?.[role]
                        ? { color: settings.roleTextColors[role] }
                        : undefined
                    }
                    className="text-sm font-medium text-slate-700 dark:text-slate-300"
                  >
                    {getRoleDisplayLabel(role, settings?.roleCustomLabels, settings?.customDeviceTypes)}
                  </span>
                  <span className="text-lg font-bold text-slate-900 dark:text-white">
                    {count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Instalaciones por tipo */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Instalaciones por tecnología
        </h2>
        {installationTypeEntries.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
            No hay parques ni instalaciones dadas de alta en este navegador.
          </p>
        ) : (
          <div className="mt-4 flex flex-wrap gap-3">
            {installationTypeEntries.map(([type, count]) => (
              <div
                key={type}
                className="flex min-w-[180px] items-center gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 dark:bg-emerald-500/10"
              >
                <div className="rounded-lg bg-emerald-500/20 p-2 text-emerald-600 dark:text-emerald-400">
                  <Wind className="h-4 w-4" />
                </div>
                <div>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {INSTALLATION_TYPE_LABELS[type]}
                  </span>
                  <span className="text-lg font-bold text-slate-900 dark:text-white">
                    {count}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Alertas de consistencia y estado local */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-center gap-2">
            {(metrics?.duplicateIpsDetected ?? 0) > 0 ||
            (metrics?.incoherentIpsDetected ?? 0) > 0 ||
            (metrics?.pendingConnections ?? 0) > 0 ? (
              <AlertCircle className="h-5 w-5 text-amber-500" />
            ) : (
              <CheckCircle2 className="h-5 w-5 text-emerald-500" />
            )}
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Alertas de consistencia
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

        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <HardDrive className="h-5 w-5 text-emerald-500" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Persistencia local y sincronización
              </h2>
            </div>
            <Link
              to="/administracion"
              className="text-xs font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
            >
              Configurar en Administración
            </Link>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Usa el botón superior <strong>Sincronización</strong> (verde = al día, rojo = cambios o JSON más actual pendiente) desde cualquier pantalla.
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Última copia JSON registrada (hora España):{' '}
            <strong>
              {metrics?.lastBackupAt
                ? formatDateTimeEs(metrics.lastBackupAt)
                : 'Ninguna todavía'}
            </strong>
          </p>
        </section>
      </div>
    </div>
  );
};
