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
  FileSpreadsheet,
  FolderSync,
  HardDrive,
  History,
  Laptop,
  LayoutDashboard,
  LifeBuoy,
  Network,
  Palette,
  Search,
  Server,
  Settings,
  Shapes,
  ShieldAlert,
  ShieldCheck,
  Undo2,
  Wind,
} from 'lucide-react';
import { useAppContext } from './AppContext';
import { APP_VERSION } from '../storage/version';
import { getLocalDeviceAlias } from '../storage/multiDeviceControl';
import { DeletionUndoBanner } from '../components/ui/DeletionUndoBanner';
import { GlobalSyncHeaderBar } from '../components/ui/GlobalSyncHeaderBar';
import { WindTurbineIcon } from '../components/ui/DeviceIconBadge';
import { ScrollToTopButton } from '../components/ui/ScrollToTopButton';
import { WindSyncDiscrepancyModal } from '../components/ui/WindSyncDiscrepancyModal';
import { WelcomeOnboardingModal } from '../components/ui/WelcomeOnboardingModal';
import { GlobalCommandPaletteModal } from '../components/ui/GlobalCommandPaletteModal';

const INSTALLATIONS_CHILD_ITEMS = [
  { to: '/validacion', label: 'Validación y Versiones', icon: ShieldCheck },
  { to: '/exportaciones', label: 'Exportación Documental', icon: Archive },
] as const;

const MIDDLE_NAV_ITEMS = [
  { to: '/inventario', label: 'Inventario', icon: Server },
  { to: '/esquemas', label: 'Esquemas', icon: Network },
  { to: '/aerogeneradores', label: 'Aerogeneradores', icon: WindTurbineIcon },
  { to: '/importaciones', label: 'Cargar Plantilla', icon: FileSpreadsheet },
] as const;

const SUPPORT_CHILD_ITEMS = [
  { to: '/asistente', label: 'Asistente Técnico', icon: Bot },
] as const;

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

export const PspnetMeshBrandIcon: React.FC<{ className?: string }> = ({
  className = 'h-9 w-9',
}) => (
  <svg
    viewBox="0 0 44 44"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <linearGradient
        id="pspBrandMeshGrad"
        x1="6"
        y1="8"
        x2="38"
        y2="36"
        gradientUnits="userSpaceOnUse"
      >
        <stop offset="0%" stopColor="#2dd4bf" />
        <stop offset="50%" stopColor="#0ea5e9" />
        <stop offset="100%" stopColor="#3b82f6" />
      </linearGradient>
    </defs>
    {/* Malla cuadrilátera inclinada con sus dos diagonales internas */}
    <line
      x1="11"
      y1="14"
      x2="33"
      y2="9"
      stroke="url(#pspBrandMeshGrad)"
      strokeWidth="2.3"
      strokeLinecap="round"
    />
    <line
      x1="33"
      y1="9"
      x2="32"
      y2="32"
      stroke="url(#pspBrandMeshGrad)"
      strokeWidth="2.3"
      strokeLinecap="round"
    />
    <line
      x1="32"
      y1="32"
      x2="10"
      y2="35"
      stroke="url(#pspBrandMeshGrad)"
      strokeWidth="2.3"
      strokeLinecap="round"
    />
    <line
      x1="10"
      y1="35"
      x2="11"
      y2="14"
      stroke="url(#pspBrandMeshGrad)"
      strokeWidth="2.3"
      strokeLinecap="round"
    />
    <line
      x1="11"
      y1="14"
      x2="32"
      y2="32"
      stroke="url(#pspBrandMeshGrad)"
      strokeWidth="2"
      strokeLinecap="round"
      opacity="0.85"
    />
    <line
      x1="10"
      y1="35"
      x2="33"
      y2="9"
      stroke="url(#pspBrandMeshGrad)"
      strokeWidth="2"
      strokeLinecap="round"
      opacity="0.85"
    />
    {/* 4 nodos anulares (esmeralda arriba-izquierda y abajo-derecha; azul arriba-derecha y abajo-izquierda) */}
    <circle
      cx="11"
      cy="14"
      r="4.1"
      className="fill-white dark:fill-[#121a24]"
      stroke="#2dd4bf"
      strokeWidth="2.5"
    />
    <circle
      cx="33"
      cy="9"
      r="4.1"
      className="fill-white dark:fill-[#121a24]"
      stroke="#3b82f6"
      strokeWidth="2.5"
    />
    <circle
      cx="10"
      cy="35"
      r="4.1"
      className="fill-white dark:fill-[#121a24]"
      stroke="#3b82f6"
      strokeWidth="2.5"
    />
    <circle
      cx="32"
      cy="32"
      r="4.1"
      className="fill-white dark:fill-[#121a24]"
      stroke="#2dd4bf"
      strokeWidth="2.5"
    />
  </svg>
);

export const Layout: React.FC = () => {
  const { readOnly, readOnlyReason, initError } = useAppContext();
  const location = useLocation();
  const navigate = useNavigate();

  const isOnInstallationsExact = location.pathname === '/instalaciones';
  const isOnInstallationsFamily =
    location.pathname === '/instalaciones' ||
    location.pathname === '/validacion' ||
    location.pathname === '/exportaciones';

  const isOnSupportExact = location.pathname === '/soporte';
  const isOnSupportFamily =
    location.pathname === '/soporte' || location.pathname === '/asistente';

  const isOnAdmin = location.pathname === '/administracion';

  const [installationsSubmenuOpen, setInstallationsSubmenuOpen] =
    useState<boolean>(
      () =>
        location.pathname === '/validacion' ||
        location.pathname === '/exportaciones'
    );
  const [supportSubmenuOpen, setSupportSubmenuOpen] = useState<boolean>(
    () => location.pathname === '/asistente'
  );
  const [adminSubmenuOpen, setAdminSubmenuOpen] = useState<boolean>(false);

  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [deviceAlias, setDeviceAlias] = useState<string>(() =>
    getLocalDeviceAlias()
  );

  const activeSectionParam = new URLSearchParams(location.search).get('sec');

  useEffect(() => {
    if (!isOnInstallationsFamily) {
      setInstallationsSubmenuOpen(false);
    } else if (
      location.pathname === '/validacion' ||
      location.pathname === '/exportaciones'
    ) {
      setInstallationsSubmenuOpen(true);
    }

    if (!isOnSupportFamily) {
      setSupportSubmenuOpen(false);
    } else if (location.pathname === '/asistente') {
      setSupportSubmenuOpen(true);
    }

    if (!isOnAdmin) {
      setAdminSubmenuOpen(false);
    }
  }, [
    isOnAdmin,
    isOnInstallationsFamily,
    isOnSupportFamily,
    location.pathname,
  ]);

  useEffect(() => {
    const syncAlias = () => setDeviceAlias(getLocalDeviceAlias());
    window.addEventListener('pspnet-multidevice-updated', syncAlias);
    window.addEventListener('storage', syncAlias);
    return () => {
      window.removeEventListener('pspnet-multidevice-updated', syncAlias);
      window.removeEventListener('storage', syncAlias);
    };
  }, []);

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
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 md:flex-row dark:bg-[#0b1118] dark:text-slate-100">
      <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-white md:sticky md:top-0 md:h-screen md:w-64 md:overflow-y-auto md:border-r md:border-b-0 dark:border-[#223042] dark:bg-[#121a24]">
        {/* Cabecera limpia de marca: Icono de malla de 4 nodos + PSPnet Manager + versión */}
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4 dark:border-[#223042]">
          <PspnetMeshBrandIcon className="h-9 w-9 shrink-0" />
          <div>
            <span className="block text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">
              PSPnet Manager
            </span>
            <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
              v{APP_VERSION}
            </span>
          </div>
        </div>

        {/* Orden exacto lateral: Inicio -> Instalaciones (desplegable) -> Inventario -> Esquemas -> Aerogeneradores -> Cargar Plantilla -> Soporte (desplegable) -> Administración (desplegable) */}
        <nav
          aria-label="Navegación principal"
          className="flex flex-1 flex-row gap-1 overflow-x-auto p-3 md:flex-col md:overflow-x-visible"
        >
          {/* 1. Inicio */}
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                isActive
                  ? 'bg-emerald-500/15 text-emerald-600 ring-1 ring-emerald-500/30 dark:text-emerald-400'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
              }`
            }
          >
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            <span>Inicio</span>
          </NavLink>

          {/* 2. Instalaciones (con desplegable de Validación y Versiones + Exportación Documental) */}
          <div className="flex flex-col">
            <div
              className={`flex items-center justify-between rounded-xl transition-colors ${
                isOnInstallationsExact
                  ? 'bg-emerald-500/15 text-emerald-600 ring-1 ring-emerald-500/30 dark:text-emerald-400'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
              }`}
            >
              <NavLink
                to="/instalaciones"
                className="flex flex-1 items-center gap-3 py-2.5 pr-1 pl-3.5 text-sm font-medium whitespace-nowrap"
              >
                <Wind className="h-4 w-4 shrink-0" />
                <span>Instalaciones</span>
              </NavLink>

              <button
                type="button"
                aria-label={
                  installationsSubmenuOpen
                    ? 'Contraer apartados de Instalaciones'
                    : 'Expandir apartados de Instalaciones'
                }
                aria-expanded={installationsSubmenuOpen}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setInstallationsSubmenuOpen((prev) => !prev);
                }}
                className="mr-1.5 rounded-lg p-1.5 transition hover:bg-slate-200/70 dark:hover:bg-slate-700/60"
              >
                {installationsSubmenuOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0" />
                )}
              </button>
            </div>

            {installationsSubmenuOpen && (
              <div className="mt-1 ml-5 hidden flex-col gap-0.5 border-l border-slate-200 pl-2.5 md:flex dark:border-[#223042]">
                {INSTALLATIONS_CHILD_ITEMS.map(({ to, label, icon: SubIcon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    className={({ isActive }) =>
                      `flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
                        isActive
                          ? 'bg-emerald-500/15 font-bold text-emerald-700 dark:text-emerald-300'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
                      }`
                    }
                  >
                    <SubIcon className="h-3.5 w-3.5 shrink-0 opacity-80" />
                    <span className="truncate">{label}</span>
                  </NavLink>
                ))}
              </div>
            )}
          </div>

          {/* 3..6. Inventario, Esquemas, Aerogeneradores, Cargar Plantilla */}
          {MIDDLE_NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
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

          {/* 7. Soporte (con desplegable de Asistente Técnico) */}
          <div className="flex flex-col">
            <div
              className={`flex items-center justify-between rounded-xl transition-colors ${
                isOnSupportExact
                  ? 'bg-emerald-500/15 text-emerald-600 ring-1 ring-emerald-500/30 dark:text-emerald-400'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
              }`}
            >
              <NavLink
                to="/soporte"
                className="flex flex-1 items-center gap-3 py-2.5 pr-1 pl-3.5 text-sm font-medium whitespace-nowrap"
              >
                <LifeBuoy className="h-4 w-4 shrink-0" />
                <span>Soporte</span>
              </NavLink>

              <button
                type="button"
                aria-label={
                  supportSubmenuOpen
                    ? 'Contraer apartados de Soporte'
                    : 'Expandir apartados de Soporte'
                }
                aria-expanded={supportSubmenuOpen}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSupportSubmenuOpen((prev) => !prev);
                }}
                className="mr-1.5 rounded-lg p-1.5 transition hover:bg-slate-200/70 dark:hover:bg-slate-700/60"
              >
                {supportSubmenuOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0" />
                )}
              </button>
            </div>

            {supportSubmenuOpen && (
              <div className="mt-1 ml-5 hidden flex-col gap-0.5 border-l border-slate-200 pl-2.5 md:flex dark:border-[#223042]">
                {SUPPORT_CHILD_ITEMS.map(({ to, label, icon: SubIcon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    className={({ isActive }) =>
                      `flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
                        isActive
                          ? 'bg-emerald-500/15 font-bold text-emerald-700 dark:text-emerald-300'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200'
                      }`
                    }
                  >
                    <SubIcon className="h-3.5 w-3.5 shrink-0 opacity-80" />
                    <span className="truncate">{label}</span>
                  </NavLink>
                ))}
              </div>
            )}
          </div>

          {/* 8. Administración (con desplegable de subsecciones) */}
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
              <div className="mt-1 ml-5 hidden flex-col gap-0.5 border-l border-slate-200 pl-2.5 md:flex dark:border-[#223042]">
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
        {/* Cabecera superior en 3 zonas: Izquierda ("Usuario: nombre_del_dispositivo"), Centro (Buscador general centrado), Derecha (Sincronización + Campana de avisos + Interruptor Claro/Oscuro) */}
        <header className="grid grid-cols-1 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 py-2.5 md:px-6 xl:grid-cols-[1fr_minmax(320px,460px)_1fr] dark:border-[#223042] dark:bg-[#121a24]">
          {/* Izquierda: Usuario: nombre_del_dispositivo */}
          <div className="flex items-center justify-start">
            <div
              title="Identificador de este equipo (puedes renombrarlo dentro del botón Sincronización)"
              className="inline-flex max-w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-[#223042] dark:bg-[#182230] dark:text-slate-200"
            >
              <Laptop className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              <span className="truncate">
                <span className="font-normal text-slate-500 dark:text-slate-400">
                  Usuario:{' '}
                </span>
                <strong className="font-bold text-slate-900 dark:text-white">
                  {deviceAlias}
                </strong>
              </span>
            </div>
          </div>

          {/* Centro: Barra de buscar general centrada */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              title="Abrir buscador general instantáneo (Ctrl + K)"
              className="inline-flex w-full max-w-md items-center justify-between gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-600 shadow-sm transition hover:border-emerald-500 hover:text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300 dark:hover:border-emerald-500 dark:hover:text-white"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Search className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                <span className="truncate">
                  Buscar instalación, equipo, IP, serie, aero…
                </span>
              </span>
              <kbd className="shrink-0 rounded border border-slate-300 bg-white px-1.5 py-0.2 font-mono text-[10px] font-bold text-slate-500 dark:border-[#2a3a4e] dark:bg-[#212e40] dark:text-slate-400">
                Ctrl+K
              </kbd>
            </button>
          </div>

          {/* Derecha: Deshacer / Revertir / Sincronización / Campana de avisos / Conmutador Claro-Oscuro */}
          <div className="flex items-center justify-end">
            <GlobalSyncHeaderBar />
          </div>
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
