import React, { useEffect, useState } from 'react';
import { FolderSync, Laptop, Network, Sparkles, Upload } from 'lucide-react';
import { db } from '../../storage/db';
import {
  getLinkedDirectoryHandle,
  isDirectoryPickerSupported,
  listAvailableBackupsInLinkedFolder,
  pickAndLinkLocalBackupFolder,
} from '../../storage/localFolderSync';
import {
  detectBrowserAndOsLabel,
  flushOwnDeviceControlFileToFolder,
  getLocalDeviceAlias,
  isWelcomeOnboardingDismissed,
  markLocalDeviceSyncedInControl,
  setWelcomeOnboardingDismissed,
  updateLocalDeviceAliasAndFlush,
} from '../../storage/multiDeviceControl';
import { storageMaintenanceRepository } from '../../storage/repositories/storageMaintenanceRepository';
import { useAppContext } from '../../app/AppContext';

export const WelcomeOnboardingModal: React.FC = () => {
  const { ready, readOnly, refreshSettings } = useAppContext();
  const [open, setOpen] = useState(false);
  const [aliasInput, setAliasInput] = useState(() => getLocalDeviceAlias());
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!ready || readOnly) return;
    if (isWelcomeOnboardingDismissed()) return;

    let cancelled = false;
    void (async () => {
      const [instCount, devCount, existingHandle] = await Promise.all([
        db.installations.count(),
        db.devices.count(),
        getLinkedDirectoryHandle(),
      ]);
      if (cancelled) return;
      // Sólo abrir si la base local está limpia (0 instalaciones y 0 dispositivos) y aún no tiene carpeta vinculada
      if (instCount === 0 && devCount === 0 && !existingHandle) {
        setAliasInput(getLocalDeviceAlias());
        setOpen(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [ready, readOnly]);

  if (!open) return null;

  const handleLinkFolderAndAutoSync = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await updateLocalDeviceAliasAndFlush(
        aliasInput.trim() || detectBrowserAndOsLabel()
      );
      await pickAndLinkLocalBackupFolder();

      const listing = await listAvailableBackupsInLinkedFolder(true);
      if (listing.files.length > 0) {
        // Auto-hidratación inmediata con el JSON más reciente
        const newest = listing.files[0];
        await storageMaintenanceRepository.importFullSnapshot(newest.rawText);
        await markLocalDeviceSyncedInControl(newest.fileName);
        await refreshSettings();
        window.dispatchEvent(
          new CustomEvent('pspnet-force-sync-recheck', {
            detail: { syncedFileName: newest.fileName },
          })
        );
      } else {
        // Carpeta vacía: dejar lista la subcarpeta _pspnet_sync_control/
        await flushOwnDeviceControlFileToFolder(false);
        window.dispatchEvent(new CustomEvent('pspnet-force-sync-recheck'));
      }

      setWelcomeOnboardingDismissed(true);
      setOpen(false);
    } catch (err) {
      // Si canceló el selector de carpeta no bloqueamos
      if (err instanceof DOMException && err.name === 'AbortError') {
        setBusy(false);
        return;
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo vincular o sincronizar la carpeta seleccionada.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleManualJsonUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await updateLocalDeviceAliasAndFlush(
        aliasInput.trim() || detectBrowserAndOsLabel()
      );
      const rawText = await file.text();
      await storageMaintenanceRepository.importFullSnapshot(rawText);
      await markLocalDeviceSyncedInControl(file.name);
      await refreshSettings();
      window.dispatchEvent(
        new CustomEvent('pspnet-force-sync-recheck', {
          detail: { syncedFileName: file.name },
        })
      );
      setWelcomeOnboardingDismissed(true);
      setOpen(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'El archivo seleccionado no es un backup JSON válido de PSPnet Manager.'
      );
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleStartFromScratch = async () => {
    await updateLocalDeviceAliasAndFlush(
      aliasInput.trim() || detectBrowserAndOsLabel()
    );
    setWelcomeOnboardingDismissed(true);
    setOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-emerald-500/35 bg-white p-6 shadow-2xl dark:bg-[#121a24]">
        <div className="flex items-start gap-3.5 border-b border-slate-200 pb-4 dark:border-[#223042]">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-500 ring-1 ring-emerald-500/30">
            <Network className="h-6 w-6" />
          </div>
          <div>
            <h2
              id="welcome-modal-title"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              Bienvenido a PSPnet Manager
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Gestión 100 % local de inventario de instalaciones renovables, direccionamiento IPv4/VLAN y esquemas de red. Vincula tu carpeta de backups para cargar automáticamente tus datos y coordinar cambios entre equipos.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-4 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-[#223042] dark:bg-[#182230]">
            <label
              htmlFor="welcome-device-alias"
              className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200"
            >
              <Laptop className="h-3.5 w-3.5 text-emerald-500" />
              <span>Nombre / Alias para identificar este dispositivo</span>
            </label>
            <input
              id="welcome-device-alias"
              type="text"
              disabled={busy}
              value={aliasInput}
              onChange={(e) => setAliasInput(e.target.value)}
              placeholder="Ej. Portátil Campo, PC Oficina, PC Casa…"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-white"
            />
            <span className="mt-1 block text-[10.5px] text-slate-500 dark:text-slate-400">
              Se guardará en la subcarpeta <code>_pspnet_sync_control/</code> para saber desde qué equipo hay cambios pendientes. Podrás renombrarlo cuando quieras.
            </span>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 font-semibold text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <div className="space-y-2.5 pt-1">
            {isDirectoryPickerSupported() && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleLinkFolderAndAutoSync()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:opacity-50"
              >
                <FolderSync className="h-4 w-4" />
                <span>
                  {busy
                    ? 'Vinculando y sincronizando…'
                    : 'Vincular carpeta de backups y sincronizar automáticamente'}
                </span>
              </button>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 font-bold text-sky-800 hover:bg-sky-500/20 dark:text-sky-200">
                <Upload className="h-3.5 w-3.5" />
                <span>Cargar archivo JSON manual…</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  disabled={busy}
                  onChange={(e) => void handleManualJsonUpload(e)}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStartFromScratch()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
              >
                <Sparkles className="h-3.5 w-3.5 text-slate-400" />
                <span>Empezar desde cero sin carpeta</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
