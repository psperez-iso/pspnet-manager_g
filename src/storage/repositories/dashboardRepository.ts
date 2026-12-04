import type {
  InstallationType,
  ValidationStatus,
} from '../../domain/models/catalogs';
import { evaluateIpCoherence } from '../../domain/ipv4/ipv4Engine';
import { db, type PSPnetDatabase } from '../db';

export interface DashboardMetrics {
  totalInstallations: number;
  totalDevices: number;
  hiddenDevices: number;
  totalGroups: number;
  totalDiagrams: number;
  validatedInstallations: number;
  totalNetworks: number;
  totalInterfaces: number;
  totalIpAddresses: number;
  totalConnections: number;
  pendingConnections: number;
  totalWindTurbines: number;
  avifaunaTurbinesCount: number;
  avifaunaAutoCount: number;
  avifaunaManualCount: number;
  chiropteraTurbinesCount: number;
  totalNominalPowerMw: number;
  totalReleasedPowerMw: number;
  pvTotals: {
    plants: number;
    cts: number;
    inverters: number;
    stringBoxes: number;
    trackers: number;
    panels: number;
  };
  installationsByType: Partial<Record<InstallationType, number>>;
  installationsByStatus: Partial<Record<ValidationStatus, number>>;
  devicesByRole: Record<string, number>;
  turbinesByTechnologist: Record<string, number>;
  duplicateIpsDetected: number;
  incoherentIpsDetected: number;
  lastBackupAt?: string;
}

export class DashboardRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async getMetrics(): Promise<DashboardMetrics> {
    const [
      installations,
      groups,
      devices,
      windTurbines,
      diagrams,
      networks,
      interfaces,
      connections,
      ipAddresses,
      settings,
    ] = await Promise.all([
      this.database.installations.toArray(),
      this.database.groups.toArray(),
      this.database.devices.toArray(),
      this.database.windTurbines.toArray(),
      this.database.diagrams.toArray(),
      this.database.networks.toArray(),
      this.database.interfaces.toArray(),
      this.database.connections.toArray(),
      this.database.ipAddresses.toArray(),
      this.database.appSettings.get('global'),
    ]);

    const installationsByType: Partial<Record<InstallationType, number>> = {};
    const installationsByStatus: Partial<Record<ValidationStatus, number>> = {};
    let validatedInstallations = 0;
    let totalNominalPowerMw = 0;
    let totalReleasedPowerMw = 0;

    const pvTotals = {
      plants: 0,
      cts: 0,
      inverters: 0,
      stringBoxes: 0,
      trackers: 0,
      panels: 0,
    };

    for (const inst of installations) {
      installationsByType[inst.type] = (installationsByType[inst.type] ?? 0) + 1;
      installationsByStatus[inst.status] =
        (installationsByStatus[inst.status] ?? 0) + 1;
      if (inst.status === 'validated') {
        validatedInstallations += 1;
      }
      if (inst.nominalPowerMw) totalNominalPowerMw += inst.nominalPowerMw;
      if (inst.releasedPowerMw) totalReleasedPowerMw += inst.releasedPowerMw;

      if (inst.type === 'pv') {
        pvTotals.plants += 1;
        pvTotals.cts += inst.pvConfig?.ctCount ?? 0;
        pvTotals.inverters += inst.pvConfig?.invertersCount ?? 0;
        pvTotals.stringBoxes += inst.pvConfig?.stringBoxesCount ?? 0;
        pvTotals.trackers += inst.pvConfig?.trackersCount ?? 0;
        pvTotals.panels += inst.pvConfig?.solarPanelsCount ?? 0;
      }
    }

    const devicesByRole: Record<string, number> = {};
    let visibleCount = 0;
    let hiddenCount = 0;
    for (const dev of devices) {
      if (!dev.isHidden) {
        visibleCount += 1;
        devicesByRole[dev.role] = (devicesByRole[dev.role] ?? 0) + 1;
      } else {
        hiddenCount += 1;
      }
    }

    const turbinesByTechnologist: Record<string, number> = {};
    let avifaunaAutoCount = 0;
    let avifaunaManualCount = 0;
    let chiropteraTurbinesCount = 0;

    for (const tb of windTurbines) {
      const tech = tb.technologist?.trim() || 'Sin tecnólogo';
      turbinesByTechnologist[tech] = (turbinesByTechnologist[tech] ?? 0) + 1;
      if (tb.avifaunaMode === 'auto') avifaunaAutoCount += 1;
      else if (tb.avifaunaMode === 'manual') avifaunaManualCount += 1;
      if (tb.hasChiroptera) chiropteraTurbinesCount += 1;
    }

    const seenIpsByInstallation = new Map<string, number>();
    const netMap = new Map(networks.map((n) => [n.id, n]));
    let incoherentIpsDetected = 0;

    for (const ip of ipAddresses) {
      const key = `${ip.installationId}::${ip.address}`;
      seenIpsByInstallation.set(key, (seenIpsByInstallation.get(key) ?? 0) + 1);

      const assocNet = ip.networkId ? netMap.get(ip.networkId) : undefined;
      const issues = evaluateIpCoherence({
        ipAddress: ip.address,
        prefixLength: ip.prefixLength,
        gateway: ip.gateway,
        vlanId: ip.vlanId,
        associatedNetwork: assocNet
          ? {
              cidr: assocNet.cidr,
              vlanId: assocNet.vlanId,
              defaultGateway: assocNet.defaultGateway,
            }
          : undefined,
      });
      if (issues.length > 0) {
        incoherentIpsDetected += 1;
      }
    }

    let duplicateIpsDetected = 0;
    for (const count of seenIpsByInstallation.values()) {
      if (count > 1) duplicateIpsDetected += 1;
    }

    const pendingConnections = connections.filter(
      (c) => c.validationState !== 'confirmed'
    ).length;

    return {
      totalInstallations: installations.length,
      totalDevices: visibleCount,
      hiddenDevices: hiddenCount,
      totalGroups: groups.filter((g) => !g.hidden).length,
      totalDiagrams: diagrams.length,
      validatedInstallations,
      totalNetworks: networks.length,
      totalInterfaces: interfaces.filter((i) => !i.hidden).length,
      totalIpAddresses: ipAddresses.length,
      totalConnections: connections.length,
      pendingConnections,
      totalWindTurbines: windTurbines.length,
      avifaunaTurbinesCount: avifaunaAutoCount + avifaunaManualCount,
      avifaunaAutoCount,
      avifaunaManualCount,
      chiropteraTurbinesCount,
      totalNominalPowerMw: Math.round(totalNominalPowerMw * 100) / 100,
      totalReleasedPowerMw: Math.round(totalReleasedPowerMw * 100) / 100,
      pvTotals,
      installationsByType,
      installationsByStatus,
      devicesByRole,
      turbinesByTechnologist,
      duplicateIpsDetected,
      incoherentIpsDetected,
      lastBackupAt: settings?.lastBackupAt,
    };
  }
}

export const dashboardRepository = new DashboardRepository(db);
