import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import { InterfaceRepository } from '../../src/storage/repositories/interfaceRepository';
import { IpAddressRepository } from '../../src/storage/repositories/ipAddressRepository';
import { ConnectionRepository } from '../../src/storage/repositories/connectionRepository';
import { StorageMaintenanceRepository } from '../../src/storage/repositories/storageMaintenanceRepository';
import { deletionUndoManager } from '../../src/storage/repositories/deletionUndoService';
import {
  chooseDistributedHandlesForEdges,
  computeDeterministicAutoLayout,
  resolveRootHostDeviceId,
} from '../../src/domain/topology/topologyEngine';
import { IP_CATEGORIES } from '../../src/domain/models/catalogs';

describe('Fase 4 FIX — Mejoras de topología, NAT, unificación de hijos, borrado reversible y Reset', () => {
  it('sitúa IP corporativa primero, crea rol Tecnólogo, enlaza NAT al FW, lista duplicados y sugiere uniones automáticas', async () => {
    expect(IP_CATEGORIES[0]).toBe('nat_corporate');

    const dbName = `test-4fix-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const ifaceRepo = new InterfaceRepository(testDb);
    const ipRepo = new IpAddressRepository(testDb);
    const connRepo = new ConnectionRepository(testDb);

    const { installation, primaryDiagram } = await instRepo.create({
      name: 'Planta Renovables FIX',
      type: 'wind',
    });

    // Verificar columnas por defecto y orden exacto de la tabla auxiliar: Equipo, IP CORP / NAT, gateway, IP LOCAL
    expect(primaryDiagram.auxTableConfig.columns).toEqual([
      'name',
      'natIp',
      'gateway',
      'localIp',
    ]);

    const fw = await devRepo.create({
      installationId: installation.id,
      name: 'Firewall Perimetral',
      role: 'firewall',
    });
    await ipRepo.create({
      deviceId: fw.id,
      address: '10.205.33.7',
      prefixOrMask: 28,
    });

    const sw = await devRepo.create({
      installationId: installation.id,
      name: 'Switch Principal',
      role: 'switch',
    });
    await ipRepo.create({
      deviceId: sw.id,
      address: '10.205.33.8',
      prefixOrMask: 28,
    });

    // Crear equipo Tecnólogo en otra red (10.2.6.10/24) enlazado por NAT al Firewall
    const opcTech = await devRepo.create({
      installationId: installation.id,
      name: 'Servidor OPC Aeros',
      role: 'technologist',
      natFirewallDeviceId: fw.id,
    });
    await ipRepo.create({
      deviceId: opcTech.id,
      category: 'local',
      address: '10.2.6.10',
      prefixOrMask: 24,
      gateway: '10.205.33.7',
    });

    // Verificar que se creó enlace NAT explícito independiente hacia el Firewall
    const connsAfterNat = await connRepo.listByInstallation(installation.id);
    expect(connsAfterNat).toHaveLength(1);
    expect(connsAfterNat[0].isNatLink).toBe(true);
    expect(connsAfterNat[0].protocolLabel).toBe('NAT');

    // Verificar candidatos de Gateway (el Firewall y el Switch aparecen disponibles)
    const gwCandidates = await ipRepo.listGatewayDeviceCandidates(
      installation.id,
      opcTech.id
    );
    expect(gwCandidates.some((c) => c.ipAddress === '10.205.33.7')).toBe(true);

    // Verificar estados de puerto ETH y detección de puerto duplicado en un mismo equipo
    const p1 = await ifaceRepo.create({
      deviceId: sw.id,
      name: 'ETH 15',
      validationState: 'pending_validation',
    });
    await ifaceRepo.create({
      deviceId: sw.id,
      name: 'eth 15',
      validationState: 'suggested',
    });

    const detailedPorts = await ifaceRepo.listDetailedByDevice(sw.id);
    expect(detailedPorts).toHaveLength(2);
    expect(detailedPorts.every((p) => p.isDuplicatePortName)).toBe(true);
    expect(detailedPorts.find((p) => p.iface.id === p1.id)?.iface.validationState).toBe(
      'pending_validation'
    );

    await ifaceRepo.confirmInterface(p1.id);
    const afterConfirmPort = await ifaceRepo.getById(p1.id);
    expect(afterConfirmPort?.validationState).toBe('confirmed');

    // Verificar listado exacto de equipos con IP duplicada
    await ipRepo.create({
      deviceId: opcTech.id,
      address: '10.205.33.8', // Colisión intencionada con Switch Principal
      prefixOrMask: 28,
    });
    const swIps = await ipRepo.listDetailedByDevice(sw.id);
    expect(swIps[0].duplicatePeers).toHaveLength(1);
    expect(swIps[0].duplicatePeers[0].deviceName).toBe('Servidor OPC Aeros');

    // Verificar asistente de uniones automáticas en estado 'suggested'
    const autoRes = await connRepo.generateSuggestedTopologyConnections(
      installation.id
    );
    expect(autoRes.createdCount).toBeGreaterThanOrEqual(1);
    const allConns = await connRepo.listByInstallation(installation.id);
    expect(
      allConns.some(
        (c) =>
          c.validationState === 'suggested' &&
          ((c.sourceDeviceId === fw.id && c.targetDeviceId === sw.id) ||
            (c.sourceDeviceId === sw.id && c.targetDeviceId === fw.id))
      )
    ).toBe(true);

    testDb.close();
    await testDb.delete();
  });

  it('unifica hijos (Hyper-V + Core + iRMC), reparte handles en distintos slots y soporta Deshacer borrado + Reset Total', async () => {
    const dbName = `test-4fix-undo-reset-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);
    deletionUndoManager.clear();

    const instRepo = new InstallationRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const maintRepo = new StorageMaintenanceRepository(testDb);

    const { installation } = await instRepo.create({
      name: 'Saso Plano Unificado',
      type: 'wind',
    });

    const hyperV = await devRepo.create({
      installationId: installation.id,
      name: 'Hyper-V',
      role: 'server',
    });
    const vmCore = await devRepo.create({
      installationId: installation.id,
      parentDeviceId: hyperV.id,
      name: 'Core',
      role: 'vm',
    });
    const irmc = await devRepo.create({
      installationId: installation.id,
      parentDeviceId: hyperV.id,
      name: 'iRMC',
      role: 'bmc_irmc',
    });

    const allDevs = await devRepo.listByInstallation(installation.id);
    const devMap = new Map(allDevs.map((d) => [d.id, d]));
    expect(resolveRootHostDeviceId(vmCore.id, devMap)).toBe(hyperV.id);
    expect(resolveRootHostDeviceId(irmc.id, devMap)).toBe(hyperV.id);

    const layout = computeDeterministicAutoLayout({
      devices: allDevs,
      groups: [],
      connections: [],
    });
    // Solo el anfitrión raíz ocupa coordenada independiente en el lienzo
    expect(layout.nodeLayouts[hyperV.id]).toBeDefined();
    expect(layout.nodeLayouts[vmCore.id]).toBeUndefined();

    // Comprobar distribución en slots distintos cuando 3 equipos se conectan al mismo Switch
    const handles = chooseDistributedHandlesForEdges({
      edges: [
        { id: 'e1', sourceId: 'sw', targetId: 'd1' },
        { id: 'e2', sourceId: 'sw', targetId: 'd2' },
        { id: 'e3', sourceId: 'sw', targetId: 'd3' },
      ],
      nodePositions: new Map([
        ['sw', { x: 400, y: 200, isSwitchBus: true }],
        ['d1', { x: 120, y: 420 }],
        ['d2', { x: 400, y: 420 }],
        ['d3', { x: 680, y: 420 }],
      ]),
    });
    const swHandles = [
      handles.get('e1')!.sourceHandle,
      handles.get('e2')!.sourceHandle,
      handles.get('e3')!.sourceHandle,
    ];
    expect(new Set(swHandles).size).toBe(3); // Los 3 cables salen por ranuras distintas sin pisarse

    // Probar borrado y Deshacer borrado
    await devRepo.deleteCascade(hyperV.id);
    expect(await devRepo.getById(hyperV.id)).toBeUndefined();
    expect(deletionUndoManager.getLatest()).not.toBeNull();

    await deletionUndoManager.undoLatest(testDb);
    const restoredHost = await devRepo.getById(hyperV.id);
    expect(restoredHost?.name).toBe('Hyper-V');

    // Probar Reset Total a cero
    await maintRepo.resetAllApplicationData();
    expect(await testDb.installations.count()).toBe(0);
    expect(await testDb.devices.count()).toBe(0);

    testDb.close();
    await testDb.delete();
  });
});
