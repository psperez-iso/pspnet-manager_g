import React, { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Bot,
  Database,
  FileSpreadsheet,
  HardDrive,
  LayoutDashboard,
  Leaf,
  Menu,
  Moon,
  Network,
  Server,
  Settings,
  Sun,
  Wind,
  X,
} from 'lucide-react';
import { useAppContext } from './AppContext';
import { APP_VERSION, CURRENT_SCHEMA_VERSION } from '../storage/version';
import { DeletionUndoBanner } from '../components/ui/DeletionUndoBanner';
import { GlobalSyncHeaderBar } from '../components/ui/GlobalSyncHeaderBar';
import { WindTurbineIcon } from '../components/ui/DeviceIconBadge';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Inicio', icon: LayoutDashboard, end: true },
  { to: '/instalaciones', label: 'Instalaciones', icon: Wind },
  { to: '/inventario', label: 'Inventario', icon: Server },
  { to: '/aerogeneradores', label: 'Aerogeneradores', icon: WindTurbineIcon },
  { to: '/esquemas', label: 'Esquemas', icon: Network },
  { to: '/importaciones', label: 'Importaciones', icon: FileSpreadsheet },
  { to: '/asistente', label: 'Asistente técnico', icon: Bot },
  { to: '/administracion', label: 'Administración', icon: Settings },
];

export const Layout: React.FC = () => {
  const { settings, setTheme, readOnly, readOnlyReason } = useAppContext();
  const [mobileOpen, setMobileOpen] = useState(false);
  const currentTheme = settings?.theme ?? 'dark';

  const handleToggleTheme = () => {
    const next = currentTheme === 'dark' ? 'light' : 'dark';
    void setTheme(next);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex items-center justify-between px-5 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 shadow-sm">
              <Leaf className="h-5 w-5 stroke-[2.2]" />
            </div>
            <div>
              <span className="block text-base font-bold tracking-tight text-slate-900 dark:text-white">
                PSPnet Manager
              </span>
              <span className="block text-[11px] font-medium tracking-wider text-slate-500 uppercase dark:text-slate-400">
                Esquemas de red · Local
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Cerrar menú lateral"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="mt-2 space-y-1 px-3" aria-label="Navegación principal">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-emerald-500 text-slate-950 font-semibold shadow-sm'
                      : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-200 p-4 dark:border-slate-800/80">
        <div className="mb-3 flex items-center justify-between rounded-lg bg-slate-100 px-3 py-2 text-xs dark:bg-slate-900/80">
          <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
            <HardDrive className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>IndexedDB local</span>
          </div>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            v{APP_VERSION} · DB v{CURRENT_SCHEMA_VERSION}
          </span>
        </div>

        <button
          type="button"
          onClick={handleToggleTheme}
          className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800/70"
          aria-label="Cambiar tema claro u oscuro"
        >
          <span>Tema: {currentTheme === 'dark' ? 'Oscuro' : 'Claro'}</span>
          {currentTheme === 'dark' ? (
            <Sun className="h-4 w-4 text-amber-400" />
          ) : (
            <Moon className="h-4 w-4 text-slate-600" />
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0b1116] dark:text-slate-100">
      {/* Sidebar escritorio */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block dark:border-slate-800/80 dark:bg-[#0d141b]">
        {sidebarContent}
      </aside>

      {/* Sidebar móvil */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 w-64 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0d141b]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Contenido principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2.5 sm:px-6 lg:px-8 dark:border-slate-800/80 dark:bg-[#0d141b]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Abrir menú de navegación"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-bold text-slate-900 lg:hidden dark:text-white">
              PSPnet Manager
            </span>
            <span className="hidden items-center gap-1.5 text-xs text-slate-500 lg:inline-flex dark:text-slate-400">
              <Database className="h-3.5 w-3.5 text-emerald-500" />
              <span>Almacenamiento 100 % local en este navegador</span>
            </span>
          </div>

          <GlobalSyncHeaderBar />
        </header>

        {readOnly && (
          <div
            role="alert"
            className="border-b border-amber-500/40 bg-amber-500/15 px-6 py-3 text-sm text-amber-800 dark:text-amber-200"
          >
            <strong>Modo de solo lectura activo:</strong> {readOnlyReason}
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
        <DeletionUndoBanner />
      </div>
    </div>
  );
};
