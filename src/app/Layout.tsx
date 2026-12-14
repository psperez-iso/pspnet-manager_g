import React, { useEffect, useState } from 'react';
import {
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  Archive,
  Award,
  Bot,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  FileSpreadsheet,
  FolderSync,
  HardDrive,
  History,
  LayoutDashboard,
  LifeBuoy,
  Moon,
  Network,
  Palette,
  Search,
  Server,
  Settings,
  Shapes,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Undo2,
  WifiOff,
  Wind,
} from 'lucide-react';
import { useAppContext } from './AppContext';
import { APP_VERSION, CURRENT_SCHEMA_VERSION } from '../storage/version';
import { DeletionUndoBanner } from '../components/ui/DeletionUndoBanner';
import { GlobalSyncHeaderBar } from '../components/ui/GlobalSyncHeaderBar';
import { WindTurbineIcon } from '../components/ui/DeviceIconBadge';
import { ScrollToTopButton } from '../components/ui/ScrollToTopButton';
import { WindSyncDiscrepancyModal } from '../components/ui/WindSyncDiscrepancyModal';
import { WelcomeOnboardingModal } from '../components/ui/WelcomeOnboardingModal';
import { GlobalCommandPaletteModal } from '../components/ui/GlobalCommandPaletteModal';
import { usePwaOfflineState } from '../pwa/pwaManager';

const PRIMARY_NAV_ITEMS = [
  { to: '/', label: 'Inicio', icon: LayoutDashboard, end: true },
  { to: '/instalaciones', label: 'Instalaciones', icon: Wind },
  { to: '/aerogeneradores', label: 'Aerogeneradores', icon: WindTurbineIcon },
  { to: '/inventario', label: 'Inventario', icon: Server },
  { to: '/esquemas', label: 'Esquemas', icon: Network },
  { to: '/validacion', label: 'Validación y Versiones', icon: ShieldCheck },
  { to: '/exportaciones', label: 'Exportación Documental', icon: Archive },
  { to: '/importaciones', label: 'Importaciones', icon: FileSpreadsheet },
  { to: '/asistente', label: 'Asistente Técnico', icon: Bot },
  { to: '/soporte', label: 'Soporte', icon: LifeBuoy },
];

export const ADMIN_SUBSECTIONS = [
  { id: 'admin-sec-sync', label: 'Sincronización JSON', icon: FolderSync },
  { id: 'admin-sec-undo', label: 'Cola Deshacer', icon: Undo2 },
  { id: 'admin-sec-storage', label: 'Espacio y PDF', icon: HardDrive },
  { id: 'admin-sec-cidr', label: 'Reglas CIDR', icon: Network },
  { id: 'admin-sec-colors', label: 'Colores y Armarios', icon: Palette },
  { id: 'admin-sec-icons-std', label: 'Iconos por Defecto', icon: Shapes },
  { id: 'admin-sec-icons-real', label: 'Iconos Realistas', icon: Server },
  { id: 'admin-sec-tech-logos', label: 'Logos Tecnólogos', icon: Award },
  { id: 'admin-sec-technologists', label: 'Tecnólogos', icon: Wind },
  { id: 'admin-sec-history', label: 'Historial', icon: History },
] as const;

export const Layout: React.FC = () => {
  const { settings, setTheme, readOnly, readOnlyReason, initError } =
    useAppContext();
  const isDark = (settings?.theme ?? 'dark') === 'dark';
  const location = useLocation();
  const navigate = useNavigate();

  const isOnAdmin = location.pathname === '/administracion';
  const [adminSubmenuOpen, setAdminSubmenuOpen] = useState<boolean>(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const { canInstall, isStandalone, swReady, isOnline, promptInstall } =
    usePwaOfflineState();

  const activeSectionParam = new URLSearchParams(location.search).get('sec');

  // Si el submenú de Administración estaba expandido y el usuario navega a cualquier otra sección fuera de /administracion, contraerlo automáticamente
  useEffect(() => {
    if (location.pathname !== '/administracion') {
      setAdminSubmenuOpen(false);
    }
  }, [location.pathname]);

  useEffect(() => {
    if (!isOnAdmin || !activeSectionParam) return;
    const t = window.setTimeout(() => {
      const el = document.getElementById(activeSectionParam);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 70);
    return () => window.clearTimeout(t);
  }, [activeSectionParam, isOnAdmin]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleJumpToAdminSubsection = (sectionId: string) => {
    if (isOnAdmin) {
      navigate(`/administracion?sec=${sectionId}`, { replace: true });
      const el = document.getElementById(sectionId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else {
      navigate(`/administracion?sec=${sectionId}`);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 md:flex-row dark:bg-[#0b1219] dark:text-slate-100">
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

        <div className="space-y-2 border-b border-slate-200/80 bg-slate-50/70 px-4 py-2.5 text-[11px] dark:border-slate-800/80 dark:bg-slate-900/50">
          <div className="flex items-center justify-between gap-2">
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

          <div className="flex flex-wrap items-center justify-between gap-1.5">
            {!isOnline ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                <WifiOff className="h-3 w-3" />
                <span>Sin red · Modo Offline</span>
              </span>
            ) : isStandalone || swReady ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                <span>✓ App Offline lista</span>
              </span>
            ) : (
              <span className="text-[10px] text-slate-400">PWA Local</span>
            )}

            {canInstall && !isStandalone && (
              <button
                type="button"
                onClick={() => void promptInstall()}
                title="Instalar PSPnet Manager en escritorio o tablet para abrirla en campo sin internet"
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2 py-0.5 text-[10.5px] font-bold text-slate-950 shadow-sm hover:bg-emerald-400"
              >
                <Download className="h-3 w-3" />
                <span>Instalar App</span>
              </button>
            )}
          </div>
        </div>

        <nav
          aria-label="Navegación principal"
          className="flex flex-1 flex-row gap-1 overflow-x-auto p-3 md:flex-col md:overflow-x-visible"
        >
          {PRIMARY_NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setAdminSubmenuOpen(false)}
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

          {/* Administración: flecha hacia abajo cuando está contraído, hacia arriba cuando está expandido, y auto-contracción al salir de Administración */}
          <div className="flex flex-col">
            <div
              className={`flex items-center justify-between rounded-xl transition-colors ${
                isOnAdmin
                  ? 'bg-emerald-500/15 text-emerald-600 ring-1 ring-emerald-500/30 dark:text-emerald-400'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
              }`}
            >
              <NavLink
                to="/administracion"
                className="flex flex-1 items-center gap-3 py-2.5 pr-1 pl-3.5 text-sm font-medium whitespace-nowrap"
              >
                <Settings className="h-4 w-4 shrink-0" />
                <span>Administración</span>
              </NavLink>

              <button
                type="button"
                aria-label={
                  adminSubmenuOpen
                    ? 'Contraer apartados de Administración'
                    : 'Expandir apartados de Administración'
                }
                aria-expanded={adminSubmenuOpen}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setAdminSubmenuOpen((prev) => !prev);
                }}
                className="mr-1.5 rounded-lg p-1.5 transition hover:bg-slate-200/70 dark:hover:bg-slate-700/60"
              >
                {adminSubmenuOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0" />
                )}
              </button>
            </div>

            {adminSubmenuOpen && (
              <div className="mt-1 ml-5 hidden flex-col gap-0.5 border-l border-slate-200 pl-2.5 md:flex dark:border-slate-800">
                {ADMIN_SUBSECTIONS.map(({ id, label, icon: SubIcon }) => {
                  const isCurrentSub = isOnAdmin && activeSectionParam === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleJumpToAdminSubsection(id)}
                      className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
                        isCurrentSub
                          ? 'bg-emerald-500/15 font-bold text-emerald-700 dark:text-emerald-300'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
                      }`}
                    >
                      <SubIcon className="h-3.5 w-3.5 shrink-0 opacity-80" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 py-2.5 md:px-8 dark:border-slate-800/80 dark:bg-[#101820]/90">
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            title="Abrir buscador global instantáneo (Ctrl + K)"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-emerald-500 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-emerald-500 dark:hover:text-white"
          >
            <Search className="h-3.5 w-3.5 text-emerald-500" />
            <span>Buscar IP, equipo, serie, VLAN, aero…</span>
            <kbd className="ml-1 rounded border border-slate-300 bg-white px-1.5 py-0.2 font-mono text-[10px] font-bold text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
              Ctrl+K
            </kbd>
          </button>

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
        <GlobalCommandPaletteModal
          open={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
        />
      </div>
    </div>
  );
};
