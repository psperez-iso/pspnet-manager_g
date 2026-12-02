import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  FolderTree,
  MapPin,
  Network,
  Pencil,
  Plus,
  Search,
  Server,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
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
import {
  CustomFieldsEditor,
  customFieldRowsToRecord,
  recordToCustomFieldRows,
  type CustomFieldRow,
} from '../../components/ui/CustomFieldsEditor';
import { useAppContext } from '../../app/AppContext';

export const InstallationsPage: React.FC = () => {
  const { readOnly, settings } = useAppContext();
  const showIds = Boolean(settings?.showTechnicalIds);

  // Filtros de listado
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<InstallationType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<ValidationStatus | 'all'>('all');

  const summaries = useLiveQuery(
    () =>
      installationRepository.listSummaries({
        query: searchQuery,
        type: typeFilter,
        status: statusFilter,
      }),
    [searchQuery, typeFilter, statusFilter],
    []
  );

  // Estado del formulario modal Crear / Editar
  const [modalOpen, setModalOpen] = useState(false);
  const [editingInstallation, setEditingInstallation] =
    useState<Installation | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [type, setType] = useState<InstallationType>('pv');
  const [location, setLocation] = useState('');
  const [status, setStatus] = useState<ValidationStatus>('in_preparation');
  const [notes, setNotes] = useState('');
  const [customRows, setCustomRows] = useState<CustomFieldRow[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Installation | null>(null);

  const openCreateModal = () => {
    setEditingInstallation(null);
    setName('');
    setCode('');
    setType('pv');
    setLocation('');
    setStatus('in_preparation');
    setNotes('');
    setCustomRows([]);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (inst: Installation) => {
    setEditingInstallation(inst);
    setName(inst.name);
    setCode(inst.code ?? '');
    setType(inst.type);
    setLocation(inst.location);
    setStatus(inst.status);
    setNotes(inst.notes);
    setCustomRows(recordToCustomFieldRows(inst.customFields));
    setFormError(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    if (submitting) return;
    setModalOpen(false);
    setEditingInstallation(null);
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);
    try {
      const customFields = customFieldRowsToRecord(customRows);
      if (editingInstallation) {
        await installationRepository.update(editingInstallation.id, {
          name,
          code,
          type,
          location,
          status:
            editingInstallation.status === 'validated' && status === 'validated'
              ? undefined
              : status,
          notes,
          customFields,
        });
      } else {
        await installationRepository.create({
          name,
          code,
          type,
          location,
          status,
          notes,
          customFields,
        });
      }
      setModalOpen(false);
      setEditingInstallation(null);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'No se pudo guardar la instalación.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickStatusChange = async (
    inst: Installation,
    nextStatus: ValidationStatus
  ) => {
    setPageError(null);
    try {
      await installationRepository.update(inst.id, { status: nextStatus });
    } catch (err) {
      setPageError(
        err instanceof Error ? err.message : 'Error al actualizar el estado.'
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setPageError(null);
    try {
      await installationRepository.deleteCascade(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      setPageError(
        err instanceof Error ? err.message : 'Error al eliminar la instalación.'
      );
      setDeleteTarget(null);
    }
  };

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    typeFilter !== 'all' ||
    statusFilter !== 'all';

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Instalaciones
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Gestión local de parques renovables, subestaciones y centros de control con ficha ampliable y resumen de inventario.
          </p>
        </div>

        <button
          type="button"
          disabled={readOnly}
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 self-start rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-sm transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          <span>Nueva instalación</span>
        </button>
      </div>

      {pageError && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300"
        >
          {pageError}
        </div>
      )}

      {/* Barra de búsqueda y filtros */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por nombre, código, ubicación o campo ampliable…"
              aria-label="Buscar instalaciones"
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <select
              aria-label="Filtrar por tipo de instalación"
              value={typeFilter}
              onChange={(e) =>
                setTypeFilter(e.target.value as InstallationType | 'all')
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="all">Todos los tipos</option>
              {INSTALLATION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {INSTALLATION_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <select
              aria-label="Filtrar por estado documental"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as ValidationStatus | 'all')
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="all">Todos los estados</option>
              {VALIDATION_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {VALIDATION_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-2.5 text-xs dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400">
              Mostrando {summaries.length} resultado(s) filtrados
            </span>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setTypeFilter('all');
                setStatusFilter('all');
              }}
              className="font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
            >
              Limpiar filtros
            </button>
          </div>
        )}
      </section>

      {/* Listado de instalaciones con vista rápida de dispositivos e IP */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800/90 dark:bg-[#111921]">
        <div className="flex flex-col justify-between gap-1 sm:flex-row sm:items-center">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Instalaciones registradas ({summaries.length})
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Identificadas por UUID interno estable (nombres repetidos permitidos)
          </span>
        </div>

        {summaries.length === 0 ? (
          <div className="mt-6 rounded-xl border border-dashed border-slate-300 p-8 text-center dark:border-slate-800">
            <Wind className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
              {hasActiveFilters
                ? 'Ninguna instalación coincide con los filtros actuales.'
                : 'Todavía no hay instalaciones guardadas en este navegador.'}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Pulsa «Nueva instalación» para dar de alta un parque, subestación o centro de control.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {summaries.map(
              ({
                installation: inst,
                visibleDevicesCount,
                hiddenDevicesCount,
                groupsCount,
                ipCount,
                sampleIps,
              }) => {
                const customEntries = Object.entries(inst.customFields);
                return (
                  <div
                    key={inst.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/50 dark:hover:border-slate-700"
                  >
                    <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-bold text-slate-900 dark:text-white">
                            {inst.name}
                          </span>
                          {inst.code && (
                            <span className="rounded-md bg-slate-200 px-2 py-0.5 font-mono text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {inst.code}
                            </span>
                          )}
                          <StatusBadge status={inst.status} />
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {INSTALLATION_TYPE_LABELS[inst.type]}
                          </span>
                          {inst.location && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5" />
                              {inst.location}
                            </span>
                          )}
                          {showIds && (
                            <span className="font-mono text-[11px]">
                              ID: {inst.id.slice(0, 8)}…
                            </span>
                          )}
                          <span>Actualizado: {formatDateTimeEs(inst.updatedAt)}</span>
                        </div>

                        {/* Vista rápida de inventario, grupos e IPs */}
                        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                          <span className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-1 font-medium text-sky-800 dark:text-sky-300">
                            <Server className="h-3.5 w-3.5" />
                            {visibleDevicesCount} disp. visibles
                            {hiddenDevicesCount > 0
                              ? ` (+${hiddenDevicesCount} ocultos)`
                              : ''}
                          </span>
                          <span className="inline-flex items-center gap-1.5 rounded-lg border border-purple-500/25 bg-purple-500/10 px-2.5 py-1 font-medium text-purple-800 dark:text-purple-300">
                            <FolderTree className="h-3.5 w-3.5" />
                            {groupsCount} ubicaciones/armarios
                          </span>
                          <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-800 dark:text-emerald-300">
                            <Network className="h-3.5 w-3.5" />
                            {ipCount} IPs
                            {sampleIps.length > 0
                              ? ` (${sampleIps.join(', ')}${ipCount > sampleIps.length ? '…' : ''})`
                              : ''}
                          </span>
                        </div>

                        {/* Campos ampliables */}
                        {customEntries.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {customEntries.map(([k, v]) => (
                              <span
                                key={k}
                                className="rounded-md border border-slate-300/80 bg-white px-2 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                              >
                                <strong className="font-semibold">{k}:</strong> {v}
                              </span>
                            ))}
                          </div>
                        )}

                        {inst.notes && (
                          <p className="pt-1 text-xs whitespace-pre-line text-slate-600 dark:text-slate-300">
                            {inst.notes}
                          </p>
                        )}
                      </div>

                      {/* Acciones */}
                      <div className="flex flex-wrap items-center gap-2 self-end lg:self-start">
                        <Link
                          to={`/esquemas?installationId=${encodeURIComponent(inst.id)}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
                        >
                          <Network className="h-3.5 w-3.5" />
                          <span>Esquema</span>
                        </Link>

                        <Link
                          to={`/inventario?installationId=${encodeURIComponent(inst.id)}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-800 transition hover:bg-sky-500/20 dark:text-sky-300"
                        >
                          <Server className="h-3.5 w-3.5" />
                          <span>Inventario</span>
                        </Link>

                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => openEditModal(inst)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Editar ficha</span>
                        </button>

                        <label className="sr-only" htmlFor={`status-${inst.id}`}>
                          Estado documental de {inst.name}
                        </label>
                        <select
                          id={`status-${inst.id}`}
                          disabled={readOnly}
                          value={inst.status}
                          onChange={(e) =>
                            void handleQuickStatusChange(
                              inst,
                              e.target.value as ValidationStatus
                            )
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
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-500/20 disabled:opacity-50 dark:text-red-300"
                          aria-label={`Eliminar ${inst.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Eliminar</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }
            )}
          </div>
        )}
      </section>

      {/* Modal Crear / Editar Instalación */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="inst-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#111921]">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <h2
                  id="inst-modal-title"
                  className="text-lg font-bold text-slate-900 dark:text-white"
                >
                  {editingInstallation
                    ? `Editar instalación — ${editingInstallation.name}`
                    : 'Nueva instalación'}
                </h2>
                {editingInstallation && showIds && (
                  <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                    UUID interno: {editingInstallation.id}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                aria-label="Cerrar formulario"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="modal-inst-name"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Nombre de la instalación *
                  </label>
                  <input
                    id="modal-inst-name"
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
                    htmlFor="modal-inst-code"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Código técnico (opcional)
                  </label>
                  <input
                    id="modal-inst-code"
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
                    htmlFor="modal-inst-type"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Tipo de instalación *
                  </label>
                  <select
                    id="modal-inst-type"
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
                    htmlFor="modal-inst-status"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Estado documental
                  </label>
                  <select
                    id="modal-inst-status"
                    disabled={readOnly || submitting}
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as ValidationStatus)
                    }
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    {VALIDATION_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {VALIDATION_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="modal-inst-location"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Ubicación / Provincia / Coordenadas
                  </label>
                  <input
                    id="modal-inst-location"
                    type="text"
                    disabled={readOnly || submitting}
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Ej. Sevilla, Andalucía"
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <CustomFieldsEditor
                rows={customRows}
                onChange={setCustomRows}
                disabled={readOnly || submitting}
                helperText="Atributos ampliables de la instalación (ej. Potencia pico MW, Promotor, Operador red, Centro control)."
              />

              <div>
                <label
                  htmlFor="modal-inst-notes"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Observaciones técnicas
                </label>
                <textarea
                  id="modal-inst-notes"
                  rows={3}
                  disabled={readOnly || submitting}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Notas técnicas de la planta, enlaces WAN o detalles relevantes…"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              {editingInstallation?.status === 'validated' && (
                <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200">
                  Nota: esta instalación figura como <strong>Validada</strong>. Si modificas sus datos maestros, se conservará la versión validada previa y pasará automáticamente a <strong>Pendiente de revisión</strong>.
                </p>
              )}

              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-700 dark:text-red-300"
                >
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={closeModal}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={readOnly || submitting}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                >
                  {editingInstallation ? 'Guardar cambios' : 'Crear instalación'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        requireChallengeCode
        title="Eliminar instalación y su inventario"
        description={
          deleteTarget
            ? `¿Seguro que deseas eliminar «${deleteTarget.name}» junto con todos sus armarios, dispositivos, direcciones IP y esquemas asociados? Podrás revertirlo desde el aviso «Deshacer borrado» mientras mantengas abierta la pestaña.`
            : ''
        }
        confirmLabel="Sí, eliminar instalación"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
