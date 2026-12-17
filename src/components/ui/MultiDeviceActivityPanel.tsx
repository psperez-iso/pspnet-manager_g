import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Laptop,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  forgetPeerDeviceRecordInFolder,
  getLocalDeviceAlias,
  updateLocalDeviceAliasAndFlush,
  type EnrichedDeviceActivityItem,
  type MultiDeviceActivityReport,
} from '../../storage/multiDeviceControl';
import { formatDateTimeEs } from '../../utils/sanitize';
import { ConfirmDialog } from './ConfirmDialog';

interface MultiDeviceActivityPanelProps {
  report: MultiDeviceActivityReport;
  compact?: boolean;
  readOnly?: boolean;
  inactiveDaysThreshold?: number;
  onRefreshRequested: () => Promise<unknown> | void;
  onFeedback?: (msg: string) => void;
}

export const MultiDeviceActivityPanel: React.FC<
  MultiDeviceActivityPanelProps
> = ({
  report,
  compact = false,
  readOnly = false,
  inactiveDaysThreshold = 14,
  onRefreshRequested,
  onFeedback,
}) => {
  const [aliasInput, setAliasInput] = useState<string>(getLocalDeviceAlias());
  const [editingAlias, setEditingAlias] = useState<boolean>(false);
  const [savingAlias, setSavingAlias] = useState<boolean>(false);
  const [showHiddenInactive, setShowHiddenInactive] = useState<boolean>(false);
  const [peerToForget, setPeerToForget] =
    useState<EnrichedDeviceActivityItem | null>(null);

  useEffect(() => {
    if (!editingAlias) {
      setAliasInput(report.currentDevice.alias || getLocalDeviceAlias());
    }
  }, [editingAlias, report.currentDevice.alias]);

  const handleSaveAlias = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAlias(true);
    try {
      const saved = await updateLocalDeviceAliasAndFlush(aliasInput);
      setAliasInput(saved);
      setEditingAlias(false);
      await onRefreshRequested();
      onFeedback?.(`Nombre de este dispositivo guardado como «${saved}».`);
    } finally {
      setSavingAlias(false);
    }
  };

  const rowsToDisplay = showHiddenInactive
    ? report.allDevices
    : report.visibleDevices;

  return (
    <div className="space-y-3 text-xs whitespace-normal break-words">
      {/* Barra de identidad / Alias editable de este navegador (siempre accesible incluso si ya tenía carpeta vinculada) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-[#223042] dark:bg-[#182230]">
        <div className="flex min-w-0 items-center gap-2">
          <Laptop className="h-4 w-4 shrink-0 text-emerald-500" />
          <div className="min-w-0">
            <span className="block text-[10px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
              Identificación de este equipo / navegador
            </span>
            {!editingAlias ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="truncate text-xs text-slate-900 dark:text-white">
                  {report.currentDevice.alias}
                </strong>
                <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                  ({report.currentDevice.browserOs})
                </span>
              </div>
            ) : null}
          </div>
        </div>

        {!editingAlias ? (
          <button
            type="button"
            onClick={() => setEditingAlias(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-emerald-500 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-200"
          >
            <Pencil className="h-3 w-3 text-emerald-500" />
            <span>Renombrar equipo</span>
          </button>
        ) : (
          <form
            onSubmit={handleSaveAlias}
            className="flex flex-1 flex-wrap items-center justify-end gap-1.5"
          >
            <input
              type="text"
              autoFocus
              value={aliasInput}
              onChange={(e) => setAliasInput(e.target.value)}
              placeholder="Ej. Portátil Campo, PC Oficina…"
              className="min-w-[160px] flex-1 rounded-lg border border-emerald-500 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 dark:bg-[#182230] dark:text-white"
            />
            <button
              type="submit"
              disabled={savingAlias}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
            >
              <Check className="h-3 w-3" />
              <span>Guardar</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingAlias(false);
                setAliasInput(report.currentDevice.alias);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] text-slate-600 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
            >
              Cancelar
            </button>
          </form>
        )}
      </div>

      {/* Tabla de actividad multi-dispositivo (subcarpeta _pspnet_sync_control/) */}
      {report.supportedAndLinked && report.permissionGranted && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-900 dark:text-white">
              Actividad registrada:
            </span>

            {report.hiddenInactiveDevices.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHiddenInactive((v) => !v)}
                className="text-[10.5px] font-semibold text-sky-600 underline dark:text-sky-400"
              >
                {showHiddenInactive
                  ? 'Ocultar inactivos antiguos'
                  : `Mostrar ${report.hiddenInactiveDevices.length} inactivo(s) > ${inactiveDaysThreshold}d`}
              </button>
            )}
          </div>

          <div
            className={`overflow-x-hidden rounded-xl border border-slate-200 dark:border-[#223042] ${
              compact ? 'max-h-56 overflow-y-auto' : ''
            }`}
          >
            <table className="w-full table-fixed border-collapse text-left text-[11px]">
              <thead className="bg-slate-100 text-[10px] font-bold text-slate-600 uppercase dark:bg-[#182230] dark:text-slate-400">
                <tr>
                  <th
                    className={
                      compact
                        ? 'w-[30%] px-2.5 py-2'
                        : 'w-[22%] px-3 py-2.5'
                    }
                  >
                    Dispositivo
                  </th>
                  <th
                    className={
                      compact
                        ? 'w-[23%] px-2 py-2'
                        : 'w-[14%] px-3 py-2.5'
                    }
                  >
                    Estado
                  </th>
                  <th
                    className={
                      compact
                        ? 'w-[22%] px-2 py-2'
                        : 'w-[16%] px-3 py-2.5'
                    }
                  >
                    Actividad
                  </th>
                  {!compact && (
                    <th className="w-[24%] px-3 py-2.5">JSON base</th>
                  )}
                  <th
                    className={
                      compact
                        ? 'px-2 py-2 whitespace-nowrap'
                        : 'w-[19%] px-3 py-2.5 whitespace-nowrap'
                    }
                  >
                    Pendientes
                  </th>
                  <th
                    className={
                      compact
                        ? 'w-8 px-1.5 py-2 text-right'
                        : 'w-[5%] px-2.5 py-2.5 text-right'
                    }
                  />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {rowsToDisplay.map((dev) => {
                  const hasPending = dev.pendingChangesCount > 0;
                  return (
                    <tr
                      key={dev.deviceId}
                      className={
                        !dev.isCurrentDevice && hasPending
                          ? 'bg-amber-500/[0.08] dark:bg-[#182230]'
                          : dev.isInactiveByDays
                            ? 'opacity-60'
                            : 'bg-white dark:bg-[#121a24]'
                      }
                    >
                      <td className={compact ? 'px-2.5 py-2' : 'px-3 py-2.5'}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-bold text-slate-900 dark:text-white">
                            {dev.alias}
                          </span>
                          {dev.isCurrentDevice && (
                            <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-800 dark:text-emerald-300">
                              ESTE EQUIPO
                            </span>
                          )}
                        </div>
                        <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                          {dev.browserOs}
                        </span>
                      </td>

                      <td className={compact ? 'px-2 py-2' : 'px-3 py-2.5'}>
                        {hasPending ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold whitespace-nowrap text-amber-900 dark:text-amber-200">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span>Sin exportar ({dev.pendingChangesCount})</span>
                          </span>
                        ) : dev.isInactiveByDays ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-200 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-slate-600 dark:bg-[#212e40] dark:text-slate-400">
                            <Clock className="h-3 w-3 shrink-0" />
                            <span>Inactivo ({dev.inactiveDays}d)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold whitespace-nowrap text-emerald-800 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            <span>Al día</span>
                          </span>
                        )}
                      </td>

                      <td
                        className={`${
                          compact ? 'px-2 py-2 text-[10px]' : 'px-3 py-2.5 text-[11px]'
                        } font-mono leading-tight text-slate-600 dark:text-slate-300`}
                      >
                        {formatDateTimeEs(dev.lastActiveAt)}
                      </td>

                      {!compact && (
                        <td
                          title={dev.lastLoadedJsonFile || undefined}
                          className="truncate px-3 py-2.5 font-mono text-[10.5px] text-slate-600 dark:text-slate-300"
                        >
                          {dev.lastLoadedJsonFile || '—'}
                        </td>
                      )}

                      <td
                        className={`${
                          compact ? 'px-2 py-2 text-[10px]' : 'px-3 py-2.5 text-[11px]'
                        } text-slate-700 dark:text-slate-300`}
                      >
                        {dev.pendingSummaries.length > 0 ? (
                          <span className="line-clamp-2 break-words">
                            {dev.pendingSummaries.slice(0, 3).join(' · ')}
                            {dev.pendingSummaries.length > 3
                              ? ` (+${dev.pendingSummaries.length - 3})`
                              : ''}
                          </span>
                        ) : (
                          <span className="whitespace-nowrap text-slate-400">
                            0 pendientes
                          </span>
                        )}
                      </td>

                      <td className="px-2 py-2 text-right">
                        {!dev.isCurrentDevice && !readOnly && (
                          <button
                            type="button"
                            onClick={() => setPeerToForget(dev)}
                            title={`Olvidar / eliminar registro de «${dev.alias}»`}
                            className="rounded p-1 text-slate-400 hover:bg-red-500/10 hover:text-red-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={peerToForget !== null}
        danger
        title="Olvidar registro de dispositivo"
        description={
          peerToForget
            ? `¿Deseas eliminar el archivo de control de «${peerToForget.alias}» (${peerToForget.browserOs}) en la subcarpeta _pspnet_sync_control? Si ese equipo vuelve a abrir la app en el futuro se registrará de nuevo automáticamente.`
            : ''
        }
        confirmLabel="Sí, olvidar dispositivo"
        onConfirm={async () => {
          if (!peerToForget) return;
          const target = peerToForget;
          setPeerToForget(null);
          await forgetPeerDeviceRecordInFolder(target.deviceId);
          await onRefreshRequested();
          onFeedback?.(`Registro del dispositivo «${target.alias}» eliminado.`);
        }}
        onCancel={() => setPeerToForget(null)}
      />
    </div>
  );
};
