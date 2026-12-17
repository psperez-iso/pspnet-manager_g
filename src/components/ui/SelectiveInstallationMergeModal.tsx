import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CheckSquare,
  GitMerge,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { INSTALLATION_TYPE_LABELS } from '../../domain/models/catalogs';
import {
  storageMaintenanceRepository,
  type InstallationMergePreviewReport,
} from '../../storage/repositories/storageMaintenanceRepository';
import { formatDateTimeEs } from '../../utils/sanitize';

interface SelectiveInstallationMergeModalProps {
  open: boolean;
  fileName: string;
  rawJsonText: string | null;
  readOnly?: boolean;
  onMerged: (summaryMsg: string) => Promise<void> | void;
  onClose: () => void;
}

export const SelectiveInstallationMergeModal: React.FC<
  SelectiveInstallationMergeModalProps
> = ({
  open,
  fileName,
  rawJsonText,
  readOnly = false,
  onMerged,
  onClose,
}) => {
  const [report, setReport] = useState<InstallationMergePreviewReport | null>(
    null
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showIdentical, setShowIdentical] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [merging, setMerging] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !rawJsonText) return;
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    void storageMaintenanceRepository
      .previewInstallationsMergeFromSnapshot(rawJsonText)
      .then((rep) => {
        if (!active) return;
        setReport(rep);
        const preselected = rep.entries
          .filter(
            (e) =>
              e.mergeState === 'new_in_json' ||
              (e.mergeState === 'modified_in_json' && e.jsonIsNewer)
          )
          .map((e) => e.installationId);
        setSelectedIds(
          new Set(
            preselected.length > 0
              ? preselected
              : rep.entries
                  .filter((e) => e.mergeState !== 'identical')
                  .map((e) => e.installationId)
          )
        );
        setShowIdentical(rep.changedOrNewCount === 0);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'No se pudo analizar el archivo JSON.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, rawJsonText]);

  const visibleEntries = useMemo(() => {
    if (!report) return [];
    return showIdentical
      ? report.entries
      : report.entries.filter((e) => e.mergeState !== 'identical');
  }, [report, showIdentical]);

  if (!open || !rawJsonText) return null;

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirmMerge = async () => {
    if (readOnly || selectedIds.size === 0 || !rawJsonText) return;
    setMerging(true);
    setErrorMsg(null);
    try {
      const res =
        await storageMaintenanceRepository.mergeSelectedInstallationsFromSnapshot(
          rawJsonText,
          Array.from(selectedIds)
        );
      await onMerged(
        `Fusionadas ${res.mergedCount} instalación(es) desde «${fileName}» (${res.mergedNames.slice(0, 3).join(', ')}${res.mergedNames.length > 3 ? '…' : ''}) conservando intactos el resto de tus parques locales.`
      );
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Error al fusionar las instalaciones seleccionadas.'
      );
    } finally {
      setMerging(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[88] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#223042] dark:bg-[#121a24]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-5 dark:border-[#223042]">
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-500">
              <GitMerge className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Fusión Selectiva por Instalación (Merge sin pisar otros parques)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Archivo: <strong className="font-mono">{fileName}</strong>
                {report?.exportedAt
                  ? ` · Exportado: ${formatDateTimeEs(report.exportedAt)}`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
          {errorMsg && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 font-semibold text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-slate-500 dark:text-slate-400">
              Analizando instalaciones del archivo JSON frente a tu base local…
            </div>
          ) : report ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] dark:bg-[#182230] px-3.5 py-2.5">
                <div className="space-y-0.5">
                  <span className="block font-bold text-slate-900 dark:text-white">
                    {report.changedOrNewCount} instalación(es) con novedades o diferencias en este JSON (de {report.totalInJson} totales)
                  </span>
                  <span className="block text-[11px] text-slate-600 dark:text-slate-300">
                    Las instalaciones que NO marques aquí (incluidas tus{' '}
                    {report.localOnlyCount} planta(s) creadas solo en local) no se tocarán. Quedará un punto automático en «Deshacer cambio».
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(
                        new Set(visibleEntries.map((e) => e.installationId))
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-500/25 dark:text-emerald-300"
                  >
                    <CheckSquare className="h-3.5 w-3.5" />
                    <span>Marcar visibles</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span>Desmarcar</span>
                  </button>
                </div>
              </div>

              {report.totalInJson > report.changedOrNewCount && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={showIdentical}
                    onChange={(e) => setShowIdentical(e.target.checked)}
                    className="h-3.5 w-3.5 rounded text-emerald-500"
                  />
                  <span>
                    Mostrar también las{' '}
                    {report.totalInJson - report.changedOrNewCount} instalaciones idénticas (0 diferencias)
                  </span>
                </label>
              )}

              {visibleEntries.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 py-10 text-center dark:border-[#223042]">
                  <CheckCircle2 className="h-8 w-8 text-emerald-500" />
                  <p className="mt-2 font-bold text-slate-900 dark:text-white">
                    Todas las instalaciones de este JSON coinciden al 100 % con tus datos locales
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {visibleEntries.map((entry) => {
                    const checked = selectedIds.has(entry.installationId);
                    return (
                      <label
                        key={entry.installationId}
                        className={`flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-3 transition ${
                          checked
                            ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/30'
                            : 'border-slate-200 bg-slate-50/70 hover:border-slate-300 dark:border-[#223042] dark:bg-[#182230]'
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                          <input
                            type="checkbox"
                            disabled={readOnly}
                            checked={checked}
                            onChange={() => toggleId(entry.installationId)}
                            className="mt-0.5 h-4 w-4 rounded text-emerald-500"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-slate-900 dark:text-white">
                                {entry.name}{' '}
                                {entry.code ? `(${entry.code})` : ''}
                              </span>
                              <span className="rounded bg-slate-200 px-1.5 py-0.2 text-[10px] font-semibold text-slate-700 dark:bg-[#212e40] dark:text-slate-300">
                                {INSTALLATION_TYPE_LABELS[entry.type]}
                              </span>

                              {entry.mergeState === 'new_in_json' ? (
                                <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.2 text-[10px] font-extrabold text-emerald-800 dark:text-emerald-300">
                                  <Sparkles className="h-2.5 w-2.5" />
                                  <span>NUEVA EN JSON</span>
                                </span>
                              ) : entry.mergeState === 'modified_in_json' ? (
                                <span
                                  className={`rounded px-1.5 py-0.2 text-[10px] font-extrabold ${
                                    entry.jsonIsNewer
                                      ? 'bg-sky-500/20 text-sky-800 dark:text-sky-300'
                                      : 'bg-amber-500/20 text-amber-900 dark:text-amber-200'
                                  }`}
                                >
                                  {entry.jsonIsNewer
                                    ? 'MODIFICADA (JSON MÁS RECIENTE)'
                                    : 'MODIFICADA (LOCAL MÁS RECIENTE)'}
                                </span>
                              ) : (
                                <span className="rounded bg-slate-200 px-1.5 py-0.2 text-[10px] font-semibold text-slate-600 dark:bg-[#212e40] dark:text-slate-400">
                                  IDÉNTICA
                                </span>
                              )}
                            </div>

                            <p className="mt-1 text-[11px] text-slate-700 dark:text-slate-300">
                              {entry.diffSummary}
                            </p>

                            <span className="mt-0.5 block font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              JSON: {formatDateTimeEs(entry.jsonUpdatedAt)}
                              {entry.localUpdatedAt
                                ? `  |  Local: ${formatDateTimeEs(entry.localUpdatedAt)}`
                                : ''}
                            </span>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/80 px-5 py-3.5 text-xs dark:border-[#223042] dark:bg-[#182230]">
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            Seleccionadas para fusionar: <strong>{selectedIds.size}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 dark:border-[#2a3a4e] dark:bg-[#182230] dark:text-slate-300"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={readOnly || merging || selectedIds.size === 0}
              onClick={() => void handleConfirmMerge()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 font-extrabold text-slate-950 shadow-sm hover:bg-emerald-400 disabled:opacity-45"
            >
              <GitMerge className="h-4 w-4" />
              <span>
                {merging
                  ? 'Fusionando instalaciones…'
                  : `Fusionar ${selectedIds.size} instalación(es)`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
