import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { MapPin, Plus, Trash2, Wind } from 'lucide-react';
import {
  INSTALLATION_TYPES,
  INSTALLATION_TYPE_LABELS,
  VALIDATION_STATUSES,
  VALIDATION_STATUS_LABELS,
  type InstallationType,
  type ValidationStatus,
} from '../../domain/models/catalogs';
import type { Installation } from '../../domain/models/entities';
import { installationRepository } from '../../storage/repositories/installationRepository';
import { formatDateTimeEs } from '../../utils/sanitize';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useAppContext } from '../../app/AppContext';

export const InstallationsPage: React.FC = () => {
  const { readOnly } = useAppContext();
  const installations = useLiveQuery(() => installationRepository.listAll(), [], []);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [type, setType] = useState<InstallationType>('pv');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Installation | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      await installationRepository.create({
        name,
        code,
        type,
        location,
        notes,
      });
      setName('');
      setCode('');
      setLocation('');
      setNotes('');
    } catch (err) {
      if (err instanceof Error) {
        setFormError(err.message);
      } else {
        setFormError('No se pudo guardar la instalación.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (inst: Installation, nextStatus: ValidationStatus) => {
    try {
      await installationRepository.updateBasicInfo(inst.id, { status: nextStatus });
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Error al actualizar el estado.'
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await installationRepository.deleteCascade(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Error al eliminar la instalación.'
      );
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Instalaciones
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Registro local de parques eólicos, plantas fotovoltaicas, subestaciones y centros de control en IndexedDB.
        </p>
      </div>

      {/* Formulario de alta persistente */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Nueva instalación
        </h2>
        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="inst-name"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Nombre de la instalación *
              </label>
              <input
                id="inst-name"
                type="text"
                required
                disabled={readOnly || submitting}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. PV Aljarafe"
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="inst-code"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Código técnico (opcional)
              </label>
              <input
                id="inst-code"
                type="text"
                disabled={readOnly || submitting}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Ej. ALJ-01"
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="inst-type"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Tipo de instalación *
              </label>
              <select
                id="inst-type"
                disabled={readOnly || submitting}
                value={type}
                onChange={(e) => setType(e.target.value as InstallationType)}
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              >
                {INSTALLATION_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {INSTALLATION_TYPE_LABELS[item]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="inst-location"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Ubicación / Provincia
              </label>
              <input
                id="inst-location"
                type="text"
                disabled={readOnly || submitting}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Ej. Sevilla, Andalucía"
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="inst-notes"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Observaciones
            </label>
            <textarea
              id="inst-notes"
              rows={2}
              disabled={readOnly || submitting}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Notas técnicas iniciales de la instalación..."
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-700 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={readOnly || submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>Guardar en IndexedDB</span>
            </button>
          </div>
        </form>
      </section>

      {/* Listado persistido */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Instalaciones registradas ({installations.length})
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Identificadas por UUID interno (nombres repetidos permitidos)
          </span>
        </div>

        {installations.length === 0 ? (
          <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-slate-800">
            <Wind className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
              Todavía no hay instalaciones guardadas.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Crea un registro arriba, recarga la página (F5) o cierra y vuelve a abrir el navegador para verificar la persistencia local.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {installations.map((inst) => (
              <div
                key={inst.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 lg:flex-row lg:items-center dark:border-slate-800 dark:bg-slate-900/50"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold text-slate-900 dark:text-white">
                      {inst.name}
                    </span>
                    {inst.code && (
                      <span className="rounded-md bg-slate-200 px-2 py-0.5 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {inst.code}
                      </span>
                    )}
                    <StatusBadge status={inst.status} />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span>{INSTALLATION_TYPE_LABELS[inst.type]}</span>
                    {inst.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {inst.location}
                      </span>
                    )}
                    <span className="font-mono text-[11px]">ID: {inst.id.slice(0, 8)}…</span>
                    <span>Actualizado: {formatDateTimeEs(inst.updatedAt)}</span>
                  </div>

                  {inst.notes && (
                    <p className="pt-1 text-xs text-slate-600 dark:text-slate-300">
                      {inst.notes}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3 self-end lg:self-center">
                  <label className="sr-only" htmlFor={`status-${inst.id}`}>
                    Estado documental de {inst.name}
                  </label>
                  <select
                    id={`status-${inst.id}`}
                    disabled={readOnly}
                    value={inst.status}
                    onChange={(e) =>
                      void handleStatusChange(inst, e.target.value as ValidationStatus)
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    {VALIDATION_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {VALIDATION_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => setDeleteTarget(inst)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-500/20 dark:text-red-300"
                    aria-label={`Eliminar ${inst.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Eliminar</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Eliminar instalación"
        description={
          deleteTarget
            ? `¿Seguro que deseas eliminar «${deleteTarget.name}» (ID ${deleteTarget.id.slice(0, 8)}…) y su esquema principal asociado? Esta acción modifica IndexedDB local.`
            : ''
        }
        confirmLabel="Sí, eliminar instalación"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
