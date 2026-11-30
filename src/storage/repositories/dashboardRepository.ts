import type {
  DeviceRole,
  InstallationType,
  ValidationStatus,
} from '../../domain/models/catalogs';
import { db, type PSPnetDatabase } from '../db';

export interface DashboardMetrics {
  totalInstallations: number;
  totalDevices: number;
  totalDiagrams: number;
  validatedInstallations: number;
  totalNetworks: number;
  totalConnections: number;
  pendingConnections: number;
  installationsByType: Partial<Record<InstallationType, number>>;
  installationsByStatus: Partial<Record<ValidationStatus, number>>;
  devicesByRole: Partial<Record<DeviceRole, number>>;
  duplicateIpsDetected: number;
  lastBackupAt?: string;
}

export class DashboardRepository {
  constructor(private readonly database: PSPnetDatabase = db) {}

  async getMetrics(): Promise<DashboardMetrics> {
    const [installations, devices, diagrams, networks, connections, ipAddresses, settings] =
      await Promise.all([
        this.database.installations.toArray(),
        this.database.devices.toArray(),
        this.database.diagrams.toArray(),
        this.database.networks.toArray(),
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
    for (const dev of devices) {
      if (!dev.isHidden) {
        devicesByRole[dev.role] = (devicesByRole[dev.role] ?? 0) + 1;
      }
    }

    const seenIpsByScope = new Map<string, number>();
    for (const ip of ipAddresses) {
      const scopeKey = `${ip.installationId}::${ip.category}::${ip.address}`;
      seenIpsByScope.set(scopeKey, (seenIpsByScope.get(scopeKey) ?? 0) + 1);
    }
    let duplicateIpsDetected = 0;
    for (const count of seenIpsByScope.values()) {
      if (count > 1) {
        duplicateIpsDetected += 1;
      }
    }

    const pendingConnections = connections.filter(
      (c) => c.validationState !== 'confirmed'
    ).length;

    return {
      totalInstallations: installations.length,
      totalDevices: devices.filter((d) => !d.isHidden).length,
      totalDiagrams: diagrams.length,
      validatedInstallations,
      totalNetworks: networks.length,
      totalConnections: connections.length,
      pendingConnections,
      installationsByType,
      installationsByStatus,
      devicesByRole,
      duplicateIpsDetected,
      lastBackupAt: settings?.lastBackupAt,
    };
  }
}

export const dashboardRepository = new DashboardRepository(db);
