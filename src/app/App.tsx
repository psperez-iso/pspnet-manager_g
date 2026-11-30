import React from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useAppContext } from './AppContext';
import { Layout } from './Layout';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { InstallationsPage } from '../features/installations/InstallationsPage';
import { DiagramsOverviewPage } from '../features/diagrams/DiagramsOverviewPage';
import { PhaseModuleNoticePage } from '../features/common/PhaseModuleNoticePage';
import { AdminPage } from '../features/admin/AdminPage';

const AppShell: React.FC = () => {
  const { ready, initError } = useAppContext();

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-700 dark:bg-[#0b1116] dark:text-slate-300">
        <p className="text-sm font-medium">Inicializando base de datos local IndexedDB…</p>
      </div>
    );
  }

  if (initError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-[#0b1116]">
        <div className="max-w-lg rounded-2xl border border-red-500/30 bg-white p-6 shadow-lg dark:bg-[#111921]">
          <h1 className="text-lg font-bold text-red-600 dark:text-red-400">
            No se pudo acceder a IndexedDB
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{initError}</p>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            PSPnet Manager requiere almacenamiento local IndexedDB habilitado en el navegador.
          </p>
        </div>
      </div>
    );
  }

  return (
    <HashRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/instalaciones" element={<InstallationsPage />} />
          <Route
            path="/inventario"
            element={
              <PhaseModuleNoticePage
                title="Inventario y Direccionamiento"
                subtitle="Gestión unificada de dispositivos, interfaces físicas/virtuales, redes CIDR y VLAN."
                targetPhase="Fase 2 y Fase 3"
                scopePoints={[
                  'Fase 2: CRUD completo de dispositivos y grupos/armarios con nombres duplicados permitidos, jerarquía físico/virtual y campos ampliables.',
                  'Fase 3: Interfaces físicas/virtuales/serie, IPs locales, adicionales, corporativas NAT (EXP/TSO) y validadores IPv4/CIDR.',
                ]}
              />
            }
          />
          <Route path="/esquemas" element={<DiagramsOverviewPage />} />
          <Route
            path="/importaciones"
            element={
              <PhaseModuleNoticePage
                title="Importación de Inventarios"
                subtitle="Carga asistida de libros Excel (.xlsx) y CSV con plantillas versionadas y vista previa."
                targetPhase="Fase 5"
                scopePoints={[
                  'Compatibilidad con Plantilla_Direccionamiento_AljarafePS_v6.xlsx, Plantilla_EcoNetFlow.xlsx (v1) y plantilla nativa v2.',
                  'Limpieza de espacios no separables (NBSP), mapeo de columnas y avisos de conflicto sin bloqueo forzoso.',
                ]}
              />
            }
          />
          <Route
            path="/asistente"
            element={
              <PhaseModuleNoticePage
                title="Asistente Técnico Local"
                subtitle="Consultas en español, auditoría de consistencia y diagnóstico guiado sin IA externa."
                targetPhase="Fase 7"
                scopePoints={[
                  'Consultas directas sobre IndexedDB sin enviar datos a servicios remotos.',
                  'Distinción estricta entre Dato registrado, Resultado calculado, Hipótesis, Comprobación recomendada y No disponible.',
                  'Prohibición expresa de inventar enlaces por subred o afirmar haber ejecutado ping/Telnet.',
                ]}
              />
            }
          />
          <Route path="/administracion" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
};

export const App: React.FC = () => {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
};
