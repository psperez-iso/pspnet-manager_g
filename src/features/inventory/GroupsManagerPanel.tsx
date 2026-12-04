import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Eye,
  EyeOff,
  FolderTree,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  GROUP_TYPES,
  GROUP_TYPE_LABELS,
  type GroupType,
} from '../../domain/models/catalogs';
import type { Group, Installation } from '../../domain/models/entities';
import { groupRepository } from '../../storage/repositories/groupRepository';
import { db } from '../../storage/db';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';

interface GroupsManagerPanelProps {
  installation: Installation;
  readOnly: boolean;
  onClose: () => void;
}

export const GroupsManagerPanel: React.FC<GroupsManagerPanelProps> = ({
  installation,
  readOnly,
  onClose,
}) => {
  const groups = useLiveQuery(
    () => groupRepository.listByInstallation(installation.id),
    [installation.id],
    []
  );

  const devicesInInstallation = useLiveQuery(
    () => db.devices.where('installationId').equals(installation.id).toArray(),
    [installation.id],
    []
  );

  const [editingGroup, setEditingGroup] = useState<Group | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<GroupType>('cabinet');
  const [parentId, setParentId] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Group | null>(null);

  const groupMap = new Map(groups.map((g) => [g.id, g]));

  const countByGroup = new Map<string, number>();
  for (const dev of devicesInInstallation) {
    if (dev.groupId) {
      countByGroup.set(dev.groupId, (countByGroup.get(dev.groupId) ?? 0) + 1);
    }
  }

  const buildHierarchyLabel = (grp: Group): string => {
    const parts: string[] = [grp.name];
    const visited = new Set<string>([grp.id]);
    let cursor = grp.parentId ? groupMap.get(grp.parentId) : undefined;
    while (cursor && !visited.has(cursor.id)) {
      visited.add(cursor.id);
      parts.unshift(cursor.name);
      cursor = cursor.parentId ? groupMap.get(cursor.parentId) : undefined;
    }
    return parts.join(' ▸ ');
  };

  const resetForm = () => {
    setEditingGroup(null);
    setName('');
    setType('cabinet');
    setParentId('');
    setNotes('');
    setError(null);
  };

  const startEdit = (grp: Group) => {
    setEditingGroup(grp);
    setName(grp.name);
    setType(grp.type);
    setParentId(grp.parentId ?? '');
    setNotes(grp.notes);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (editingGroup) {
        await groupRepository.update(editingGroup.id, {
          name,
          type,
          parentId: parentId || undefined,
          notes,
        });
      } else {
        await groupRepository.create({
          installationId: installation.id,
          name,
          type,
          parentId: parentId || undefined,
          notes,
        });
      }
      resetForm();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo guardar la ubicación.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleHidden = async (grp: Group) => {
    setError(null);
    try {
      await groupRepository.update(grp.id, { hidden: !grp.hidden });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo cambiar la visibilidad.'
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setError(null);
    try {
      await groupRepository.deleteSafe(deleteTarget.id);
      if (editingGroup?.id === deleteTarget.id) {
        resetForm();
      }
      setDeleteTarget(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al eliminar la ubicación.'
      );
      setDeleteTarget(null);
    }
  };

  return (
    <section className="rounded-2xl border border-purple-500/30 bg-white p-5 shadow-sm dark:border-purple-500/25 dark:bg-[#111921]">
      <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="rounded-lg bg-purple-500/15 p-2 text-purple-600 dark:text-purple-400">
            <FolderTree className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Ubicaciones, armarios y agrupaciones — {installation.name}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Organiza armarios SCADA, subestaciones, centros de transformación (CT), cuadros PB o redes externas.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          aria-label="Cerrar panel de ubicaciones"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Formulario rápido de alta/edición de grupo */}
      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="grp-name"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Nombre de ubicación / armario *
            </label>
            <input
              id="grp-name"
              type="text"
              required
              disabled={readOnly || submitting}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. S/S-SCADA-Cabinet o CT1"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="grp-type"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Categoría
            </label>
            <select
              id="grp-type"
              disabled={readOnly || submitting}
              value={type}
              onChange={(e) => setType(e.target.value as GroupType)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              {GROUP_TYPES.map((gt) => (
                <option key={gt} value={gt}>
                  {GROUP_TYPE_LABELS[gt]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="grp-parent"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Contenedor superior (opcional)
            </label>
            <select
              id="grp-parent"
              disabled={readOnly || submitting}
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            >
              <option value="">Raíz de la instalación</option>
              {groups
                .filter((g) => g.id !== editingGroup?.id)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {buildHierarchyLabel(g)}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="grp-notes"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Notas breves
            </label>
            <input
              id="grp-notes"
              type="text"
              disabled={readOnly || submitting}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Sala edificio O&M"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>
        </div>

        {error && (
          <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-700 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          {editingGroup && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancelar edición
            </button>
          )}
          <button
            type="submit"
            disabled={readOnly || submitting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{editingGroup ? 'Actualizar ubicación' : 'Añadir ubicación'}</span>
          </button>
        </div>
      </form>

      {/* Lista de ubicaciones creadas */}
      {groups.length === 0 ? (
        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
          No hay ubicaciones ni armarios registrados aún en «{installation.name}».
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2">
          {groups.map((grp) => {
            const devCount = countByGroup.get(grp.id) ?? 0;
            return (
              <div
                key={grp.id}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  grp.hidden
                    ? 'border-dashed border-slate-300 bg-slate-100/60 opacity-75 dark:border-slate-700 dark:bg-slate-900/30'
                    : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-semibold text-slate-900 dark:text-white">
                      {buildHierarchyLabel(grp)}
                    </span>
                    {grp.hidden && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                        Oculto
                      </span>
                    )}
                  </div>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {GROUP_TYPE_LABELS[grp.type]} · {devCount} disp.
                    {grp.notes ? ` · ${grp.notes}` : ''}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => void handleToggleHidden(grp)}
                    title={grp.hidden ? 'Mostrar grupo' : 'Ocultar grupo'}
                    className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                    aria-label={grp.hidden ? `Mostrar ${grp.name}` : `Ocultar ${grp.name}`}
                  >
                    {grp.hidden ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => startEdit(grp)}
                    title="Editar grupo"
                    className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                    aria-label={`Editar ${grp.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => setDeleteTarget(grp)}
                    title="Eliminar grupo sin borrar dispositivos"
                    className="rounded-md p-1.5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                    aria-label={`Eliminar ${grp.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        requireChallengeCode
        open={deleteTarget !== null}
        title="Eliminar ubicación o armario"
        description={
          deleteTarget
            ? `Se eliminará la ubicación «${deleteTarget.name}». Los dispositivos que estuvieran asignados a ella NO se borrarán (quedarán en la instalación sin grupo asignado).`
            : ''
        }
        confirmLabel="Eliminar ubicación"
        danger={false}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
};
