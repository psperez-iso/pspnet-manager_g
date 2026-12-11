import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  LayoutDashboard,
  Wind,
  Server,
  Network,
  Archive,
  FileSpreadsheet,
  Settings,
  Sun,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Database,
} from 'lucide-react';
import { useAppContext } from './AppContext';
import { APP_VERSION, CURRENT_SCHEMA_VERSION } from '../storage/version';
import { DeletionUndoBanner } from '../components/ui/DeletionUndoBanner';
import { GlobalSyncHeaderBar } from '../components/ui/GlobalSyncHeaderBar';
import { WindTurbineIcon } from '../components/ui/DeviceIconBadge';
import { ScrollToTopButton } from '../components/ui/ScrollToTopButton';
import { WindSyncDiscrepancyModal } from '../components/ui/WindSyncDiscrepancyModal';
import { WelcomeOnboardingModal } from '../components/ui/WelcomeOnboardingModal';

const NAV_ITEMS = [
  { to: '/', label: 'Inicio', icon: LayoutDashboard, end: true },
  { to: '/instalaciones', label: 'Instalaciones', icon: Wind },
  { to: '/aerogeneradores', label: 'Aerogeneradores', icon: WindTurbineIcon },
  { to: '/inventario', label: 'Inventario', icon: Server },
  { to: '/esquemas', label: 'Esquemas', icon: Network },
  { to: '/validacion', label: 'Validación y Versiones', icon: ShieldCheck },
  { to: '/exportaciones', label: 'Exportación Documental', icon: Archive },
  { to: '/importaciones', label: 'Importaciones', icon: FileSpreadsheet },
  { to: '/administracion', label: 'Administración', icon: Settings },
];

export const Layout: React.FC = () => {
  const { settings, setTheme, readOnly, readOnlyReason, initError } =
    useAppContext();
  const isDark = (settings?.theme ?? 'dark') === 'dark';

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 md:flex-row dark:bg-[#0b1219] dark:text-slate-100">
      {/* Barra lateral fija arriba (sin necesidad de bajar el scroll para ver Tema o IndexedDB) */}
      <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-white md:sticky md:top-0 md:h-screen md:w-64 md:overflow-y-auto md:border-r md:border-b-0 dark:border-slate-800/90 dark:bg-[#101820]">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800/80">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500 ring-1 ring-emerald-500/30">
              <Network className="h-5 w-5" />
            </div>
            <div>
              <span className="block text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                PSPnet Manager
              </span>
              <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Red Renovable · v{APP_VERSION}
              </span>
            </div>
          </div>
        </div>

        {/* Estado IndexedDB y botón de Tema subidos a la parte superior visible sin hacer scroll */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/70 px-4 py-2.5 text-[11px] dark:border-slate-800/80 dark:bg-slate-900/50">
          <div className="flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
            <Database className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
            <span>IndexedDB · v{CURRENT_SCHEMA_VERSION}</span>
          </div>

          <button
            type="button"
            onClick={() => void setTheme(isDark ? 'light' : 'dark')}
            title={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {isDark ? (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-400" />
                <span>Claro</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-slate-600" />
                <span>Oscuro</span>
              </>
            )}
          </button>
        </div>

        <nav
          aria-label="Navegación principal"
          className="flex flex-1 flex-row gap-1 overflow-x-auto p-3 md:flex-col md:overflow-x-visible"
        >
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-emerald-500/15 text-emerald-600 ring-1 ring-emerald-500/30 dark:text-emerald-400'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>

      {/* Área principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-end border-b border-slate-200 bg-white/90 px-4 py-2.5 md:px-8 dark:border-slate-800/80 dark:bg-[#101820]/90">
          <GlobalSyncHeaderBar />
        </header>

        {readOnly && (
          <div
            role="alert"
            className="flex items-center gap-3 border-b border-amber-500/30 bg-amber-500/10 px-6 py-3 text-xs font-medium text-amber-800 dark:text-amber-300"
          >
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>
              <strong>Modo solo lectura activo:</strong>{' '}
              {readOnlyReason ??
                'Versión de esquema no editable por seguridad.'}
            </span>
          </div>
        )}

        {!readOnly && initError && (
          <div
            role="status"
            className="border-b border-sky-500/30 bg-sky-500/10 px-6 py-2.5 text-xs text-sky-800 dark:text-sky-300"
          >
            {initError}
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-8">
          <Outlet />
        </main>

        <DeletionUndoBanner />
        <ScrollToTopButton />
        <WindSyncDiscrepancyModal />
        <WelcomeOnboardingModal />
      </div>
    </div>
  );
};
