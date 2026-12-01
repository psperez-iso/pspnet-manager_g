import type {
  DeviceRole,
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
  installationsByType: Partial<Record<InstallationType, number>>;
  installationsByStatus: Partial<Record<ValidationStatus, number>>;
  devicesByRole: Partial<Record<DeviceRole, number>>;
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

    for (const inst of installations) {
      installationsByType[inst.type] = (installationsByType[inst.type] ?? 0) + 1;
      installationsByStatus[inst.status] = (installationsByStatus[inst.status] ?? 0) + 1;
      if (inst.status === 'validated') {
        validatedInstallations += 1;
      }
    }

    const devicesByRole: Partial<Record<DeviceRole, number>> = {};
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

    const seenIpsByInstallation = new Map<string, number>();
    const netMap = new Map(networks.map((n) => [n.id, n]));
    let incoherentIpsDetected = 0;

    for (const ip of ipAddresses) {
      const scopeKey = `${ip.installationId}::${ip.address}`;
      seenIpsByInstallation.set(
        scopeKey,
        (seenIpsByInstallation.get(scopeKey) ?? 0) + 1
      );

      const assocNet = ip.networkId ? netMap.get(ip.networkId) : undefined;
      const issues = evaluateIpCoherence({
        address: ip.address,
        prefixLength: ip.prefixLength,
        gateway: ip.gateway,
        associatedNetworkCidr: assocNet?.cidr,
        associatedNetworkVlan: assocNet?.vlanId,
        ipVlanId: ip.vlanId,
      });
      if (issues.length > 0) {
        incoherentIpsDetected += 1;
      }
    }

    let duplicateIpsDetected = 0;
    for (const count of seenIpsByInstallation.values()) {
      if (count > 1) {
        duplicateIpsDetected += 1;
      }
    }

    const pendingConnections = connections.filter(
      (c) => c.validationState !== 'confirmed'
    ).length;

    return {
      totalInstallations: installations.length,
      totalDevices: visibleCount,
      hiddenDevices: hiddenCount,
      totalGroups: groups.length,
      totalDiagrams: diagrams.length,
      validatedInstallations,
      totalNetworks: networks.length,
      totalInterfaces: interfaces.length,
      totalIpAddresses: ipAddresses.length,
      totalConnections: connections.length,
      pendingConnections,
      installationsByType,
      installationsByStatus,
      devicesByRole,
      duplicateIpsDetected,
      incoherentIpsDetected,
      lastBackupAt: settings?.lastBackupAt,
    };
  }
}

export const dashboardRepository = new DashboardRepository(db);
