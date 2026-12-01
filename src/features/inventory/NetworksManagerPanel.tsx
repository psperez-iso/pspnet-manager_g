import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Network as NetworkIcon,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { Installation, Network } from '../../domain/models/entities';
import { parseCidr } from '../../domain/ipv4/ipv4Engine';
import { networkRepository } from '../../storage/repositories/networkRepository';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';

interface NetworksManagerPanelProps {
  installation: Installation;
  readOnly: boolean;
  onClose: () => void;
}

export const NetworksManagerPanel: React.FC<NetworksManagerPanelProps> = ({
  installation,
  readOnly,
  onClose,
}) => {
  const summaries = useLiveQuery(
    () => networkRepository.listSummariesByInstallation(installation.id),
    [installation.id],
    []
  );

  const [editingNetwork, setEditingNetwork] = useState<Network | null>(null);
  const [name, setName] = useState('');
  const [subsystem, setSubsystem] = useState('');
  const [cidr, setCidr] = useState('');
  const [defaultGateway, setDefaultGateway] = useState('');
  const [vlanId, setVlanId] = useState('');
  const [vlanTag, setVlanTag] = useState('');
  const [zoneOrVrf, setZoneOrVrf] = useState('PLANT');
  const [useCustomColor, setUseCustomColor] = useState(false);
  const [colorOverride, setColorOverride] = useState('#22c55e');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Network | null>(null);

  const liveCidrPreview = cidr.trim().length > 0 ? parseCidr(cidr) : null;

  const resetForm = () => {
    setEditingNetwork(null);
    setName('');
    setSubsystem('');
    setCidr('');
    setDefaultGateway('');
    setVlanId('');
    setVlanTag('');
    setZoneOrVrf('PLANT');
    setUseCustomColor(false);
    setColorOverride('#22c55e');
    setNotes('');
    setError(null);
  };

  const startEdit = (net: Network) => {
    setEditingNetwork(net);
    setName(net.name);
    setSubsystem(net.subsystem ?? '');
    setCidr(net.cidr);
    setDefaultGateway(net.defaultGateway ?? '');
    setVlanId(net.vlanId !== undefined ? String(net.vlanId) : '');
    setVlanTag(net.vlanTag ?? '');
    setZoneOrVrf(net.zoneOrVrf ?? 'PLANT');
    if (net.colorOverride) {
      setUseCustomColor(true);
      setColorOverride(net.colorOverride);
    } else {
      setUseCustomColor(false);
      setColorOverride('#22c55e');
    }
    setNotes(net.notes);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const parsedVlan =
        vlanId.trim().length > 0 ? Number(vlanId.trim()) : undefined;
      if (
        parsedVlan !== undefined &&
        (!Number.isInteger(parsedVlan) || parsedVlan < 1 || parsedVlan > 4094)
      ) {
        throw new Error('El ID de VLAN debe estar entre 1 y 4094.');
      }

      if (editingNetwork) {
        await networkRepository.update(editingNetwork.id, {
          name,
          subsystem: subsystem || undefined,
          cidr,
          defaultGateway: defaultGateway || undefined,
          vlanId: parsedVlan,
          vlanTag: vlanTag || undefined,
          zoneOrVrf: zoneOrVrf || undefined,
          colorOverride: useCustomColor ? colorOverride : undefined,
          notes,
        });
      } else {
        await networkRepository.create({
          installationId: installation.id,
          name,
          subsystem: subsystem || undefined,
          cidr,
          defaultGateway: defaultGateway || undefined,
          vlanId: parsedVlan,
          vlanTag: vlanTag || undefined,
          zoneOrVrf: zoneOrVrf || undefined,
          colorOverride: useCustomColor ? colorOverride : undefined,
          notes,
        });
      }
      resetForm();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo guardar la red.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setError(null);
    try {
      await networkRepository.deleteSafe(deleteTarget.id);
      if (editingNetwork?.id === deleteTarget.id) {
        resetForm();
      }
      setDeleteTarget(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al eliminar la red.'
      );
      setDeleteTarget(null);
    }
  };

  return (
    <section className="rounded-2xl border border-emerald-500/30 bg-white p-5 shadow-sm dark:border-emerald-500/25 dark:bg-[#111921]">
      <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="rounded-lg bg-emerald-500/15 p-2 text-emerald-600 dark:text-emerald-400">
            <NetworkIcon className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Redes CIDR, Subredes y VLANs — {installation.name}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Representación canónica CIDR con cálculo automático de máscara decimal, rango útil y color propagado.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          aria-label="Cerrar panel de redes"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="net-name"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Nombre de red / segmento *
            </label>
            <input
              id="net-name"
              type="text"
              required
              disabled={readOnly || submitting}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. LAN_SC_ALJ o VLAN ENEL"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="net-cidr"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Rango CIDR IPv4 *
            </label>
            <input
              id="net-cidr"
              type="text"
              required
              disabled={readOnly || submitting}
              value={cidr}
              onChange={(e) => setCidr(e.target.value)}
              placeholder="Ej. 172.16.208.0/24 o 10.205.33.0/28"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="net-gw"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Gateway por defecto
            </label>
            <input
              id="net-gw"
              type="text"
              disabled={readOnly || submitting}
              value={defaultGateway}
              onChange={(e) => setDefaultGateway(e.target.value)}
              placeholder="Ej. 172.16.208.254"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="net-vlan"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                VLAN ID
              </label>
              <input
                id="net-vlan"
                type="number"
                min={1}
                max={4094}
                disabled={readOnly || submitting}
                value={vlanId}
                onChange={(e) => setVlanId(e.target.value)}
                placeholder="Ej. 208"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="net-zone"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Zona / VRF
              </label>
              <input
                id="net-zone"
                type="text"
                disabled={readOnly || submitting}
                value={zoneOrVrf}
                onChange={(e) => setZoneOrVrf(e.target.value)}
                placeholder="PLANT / EXP / TSO"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="net-subsystem"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Subsistema (opcional)
            </label>
            <input
              id="net-subsystem"
              type="text"
              disabled={readOnly || submitting}
              value={subsystem}
              onChange={(e) => setSubsystem(e.target.value)}
              placeholder="Ej. Plant SCADA, Trackers, Meters"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label
              htmlFor="net-vlantag"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Etiqueta VLAN (opcional)
            </label>
            <input
              id="net-vlantag"
              type="text"
              disabled={readOnly || submitting}
              value={vlanTag}
              onChange={(e) => setVlanTag(e.target.value)}
              placeholder="Ej. SUBST_IEDs o ISOTROL"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div className="flex items-end gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 pb-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                disabled={readOnly || submitting}
                checked={useCustomColor}
                onChange={(e) => setUseCustomColor(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-emerald-500"
              />
              <span>Color propio</span>
            </label>
            {useCustomColor && (
              <input
                type="color"
                aria-label="Color personalizado de red"
                disabled={readOnly || submitting}
                value={colorOverride}
                onChange={(e) => setColorOverride(e.target.value)}
                className="h-8 w-12 cursor-pointer rounded border border-slate-300 bg-transparent p-0.5 dark:border-slate-700"
              />
            )}
          </div>

          <div>
            <label
              htmlFor="net-notes"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Notas
            </label>
            <input
              id="net-notes"
              type="text"
              disabled={readOnly || submitting}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Observaciones de red…"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>
        </div>

        {liveCidrPreview && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3.5 py-2 text-[11px] text-slate-700 dark:text-slate-300">
            <span>
              CIDR canónico:{' '}
              <strong className="font-mono">{liveCidrPreview.canonicalCidr}</strong>
              {liveCidrPreview.hadHostBitsSet
                ? ' (normalizado automáticamente a dirección de red)'
                : ''}
            </span>
            <span>
              Máscara decimal:{' '}
              <strong className="font-mono">{liveCidrPreview.subnetMask}</strong>
            </span>
            <span>
              Rango útil:{' '}
              <strong className="font-mono">
                {liveCidrPreview.usableFirst} – {liveCidrPreview.usableLast}
              </strong>{' '}
              ({liveCidrPreview.usableHostsCount} hosts)
            </span>
            <span>
              Broadcast:{' '}
              <strong className="font-mono">{liveCidrPreview.broadcastAddress}</strong>
            </span>
          </div>
        )}

        {error && (
          <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-700 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          {editingNetwork && (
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
            <span>{editingNetwork ? 'Actualizar red' : 'Registrar red CIDR'}</span>
          </button>
        </div>
      </form>

      {summaries.length === 0 ? (
        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
          No hay subredes ni VLANs registradas aún en «{installation.name}».
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-2.5 lg:grid-cols-2">
          {summaries.map((item) => {
            const { network: net } = item;
            return (
              <div
                key={net.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900/60"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/15"
                      style={{ backgroundColor: item.effectiveColor }}
                      title={`Color efectivo: ${item.effectiveColor}`}
                    />
                    <span className="font-bold text-slate-900 dark:text-white">
                      {net.name}
                    </span>
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                      {net.cidr}
                    </span>
                    {net.vlanId !== undefined && (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                        VLAN {net.vlanId}
                      </span>
                    )}
                    {net.zoneOrVrf && (
                      <span className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300">
                        {net.zoneOrVrf}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>Máscara: {item.subnetMask}</span>
                    {net.defaultGateway && (
                      <span className="inline-flex items-center gap-1">
                        GW: <strong className="font-mono">{net.defaultGateway}</strong>
                        {!item.gatewayCoherent && (
                          <span
                            title="El gateway por defecto está fuera del CIDR de esta red"
                            className="inline-flex items-center text-red-600 dark:text-red-400"
                          >
                            <AlertTriangle className="h-3 w-3" />
                          </span>
                        )}
                      </span>
                    )}
                    <span>{item.assignedIpsCount} IPs en rango</span>
                    {net.subsystem && <span>Subsistema: {net.subsystem}</span>}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => startEdit(net)}
                    className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800"
                    aria-label={`Editar red ${net.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => setDeleteTarget(net)}
                    className="rounded-md p-1.5 text-red-600 hover:bg-red-500/10 dark:text-red-400"
                    aria-label={`Eliminar red ${net.name}`}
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
        open={deleteTarget !== null}
        title="Eliminar red / subred CIDR"
        description={
          deleteTarget
            ? `Se eliminará la definición de red «${deleteTarget.name}» (${deleteTarget.cidr}). Las direcciones IP de dispositivos que apuntaran a ella NO se borrarán.`
            : ''
        }
        confirmLabel="Eliminar red"
        danger={false}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
};
