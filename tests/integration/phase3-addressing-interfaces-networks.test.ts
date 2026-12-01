import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import { NetworkRepository } from '../../src/storage/repositories/networkRepository';
import { InterfaceRepository } from '../../src/storage/repositories/interfaceRepository';
import { IpAddressRepository } from '../../src/storage/repositories/ipAddressRepository';
import { DashboardRepository } from '../../src/storage/repositories/dashboardRepository';
import { SettingsRepository } from '../../src/storage/repositories/settingsRepository';

describe('Fase 3 — Interfaces, redes CIDR/VLAN y direccionamiento IPv4 múltiple', () => {
  it('modela casos reales multiprotocolo y multi-IP (Substation Control Unit EXP+TSO y Switch Saso Plano)', async () => {
    const dbName = `test-phase3-multiip-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const netRepo = new NetworkRepository(testDb);
    const ifaceRepo = new InterfaceRepository(testDb);
    const ipRepo = new IpAddressRepository(testDb);

    const { installation } = await instRepo.create({
      name: 'PV Aljarafe',
      type: 'pv',
      status: 'in_preparation',
    });

    const substNet = await netRepo.create({
      installationId: installation.id,
      name: 'SUBST_IEDs',
      subsystem: 'SUBSTATION',
      cidr: '172.16.172.0/22',
      defaultGateway: '172.16.172.254',
      vlanId: 172,
      zoneOrVrf: 'PLANT',
    });

    const ucsA = await devRepo.create({
      installationId: installation.id,
      name: 'Substation control Unit -A',
      role: 'plc_rtu_ucs',
      vendor: 'GE/SIEMSA',
    });

    // Crear interfaz física ETH1 e interfaz virtual SVI
    const eth1 = await ifaceRepo.create({
      deviceId: ucsA.id,
      name: 'ETH1',
      kind: 'physical',
      portNumber: 1,
      vlanMode: 'access',
      nativeVlanId: 172,
    });

    const sviMgmt = await ifaceRepo.create({
      deviceId: ucsA.id,
      name: 'VLAN172',
      kind: 'virtual_svi',
      nativeVlanId: 172,
    });

    // 1) IP local auto-asociada por rango CIDR a SUBST_IEDs (hereda GW 172.16.172.254 y VLAN 172)
    const localIp = await ipRepo.create({
      deviceId: ucsA.id,
      interfaceId: eth1.id,
      category: 'local',
      address: '172.16.172.12',
      prefixOrMask: '255.255.252.0',
    });

    expect(localIp.prefixLength).toBe(22);
    expect(localIp.networkId).toBe(substNet.id);
    expect(localIp.gateway).toBe('172.16.172.254');
    expect(localIp.vlanId).toBe(172);

    // 2) IP corporativa NAT EXP (/26) vinculada a localIp SIN crear interfaz física ficticia
    const natExp = await ipRepo.create({
      deviceId: ucsA.id,
      linkedLocalIpId: localIp.id,
      category: 'nat_corporate',
      address: '10.61.231.173',
      prefixOrMask: '/26',
    });

    // 3) IP Telecontrol TSO (/27) también vinculada a localIp
    const natTso = await ipRepo.create({
      deviceId: ucsA.id,
      linkedLocalIpId: localIp.id,
      category: 'tso_telecontrol',
      address: '10.61.195.71',
      prefixOrMask: 27,
    });

    // 4) IP adicional sobre interfaz virtual SVI
    await ipRepo.create({
      deviceId: ucsA.id,
      interfaceId: sviMgmt.id,
      category: 'additional',
      address: '172.16.172.250',
      prefixOrMask: 22,
    });

    // Verificar que no se han creado interfaces adicionales al registrar IPs NAT
    const allIfaces = await ifaceRepo.listByDevice(ucsA.id);
    expect(allIfaces).toHaveLength(2);

    const detailedIps = await ipRepo.listDetailedByDevice(ucsA.id);
    expect(detailedIps).toHaveLength(4);

    const expDetail = detailedIps.find((d) => d.ip.id === natExp.id)!;
    expect(expDetail.ip.vrfScope).toBe('EXP');
    expect(expDetail.linkedLocalIpAddress).toBe('172.16.172.12');
    expect(expDetail.effectiveColor).toBe('#3b82f6'); // Regla 10.61.0.0/16 azul

    const tsoDetail = detailedIps.find((d) => d.ip.id === natTso.id)!;
    expect(tsoDetail.ip.vrfScope).toBe('TSO');

    // Verificar que mientras la instalación está 'in_preparation', se mantiene en 'in_preparation'
    const instStillPrep = await instRepo.getById(installation.id);
    expect(instStillPrep?.status).toBe('in_preparation');

    // Eliminar interfaz física ETH1 NO borra la IP local (queda desvinculada lógicamente)
    await ifaceRepo.deleteSafe(eth1.id);
    const localAfterIfaceDelete = (await ipRepo.listByDevice(ucsA.id)).find(
      (i) => i.id === localIp.id
    );
    expect(localAfterIfaceDelete).toBeDefined();
    expect(localAfterIfaceDelete?.interfaceId).toBeUndefined();

    testDb.close();
    await testDb.delete();
  });

  it('permite guardar IPs duplicadas (colisiones NAT Aljarafe) sin bloquear, marcando alerta crítica en inventario y dashboard', async () => {
    const dbName = `test-phase3-dup-ips-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const ifaceRepo = new InterfaceRepository(testDb);
    const ipRepo = new IpAddressRepository(testDb);
    const dashRepo = new DashboardRepository(testDb);
    const settingsRepo = new SettingsRepository(testDb);

    const { installation } = await instRepo.create({
      name: 'PV Aljarafe Colisiones',
      type: 'pv',
    });

    const invMon = await devRepo.create({
      installationId: installation.id,
      name: 'Inverter 2 Monitoring',
      role: 'inverter',
      vendor: 'INGETEAM',
    });

    const ctSwitch = await devRepo.create({
      installationId: installation.id,
      name: 'CT1 SWITCH',
      role: 'switch',
      vendor: 'LEADERNET',
    });

    // Generación en lote de 8 bocas Ethernet en el switch y NO crear ninguna conexión automática por subred
    const bulkPorts = await ifaceRepo.createBulkEthernetPorts({
      deviceId: ctSwitch.id,
      prefix: 'ETH',
      startPort: 1,
      endPort: 8,
    });
    expect(bulkPorts).toHaveLength(8);
    expect(await testDb.connections.count()).toBe(0); // Nunca inferir enlaces físicos por subred

    // Asignar la misma IP corporativa 10.61.231.148/26 a ambos equipos (caso real Aljarafe)
    await ipRepo.create({
      deviceId: invMon.id,
      category: 'nat_corporate',
      address: '10.61.231.148',
      prefixOrMask: '/26',
    });

    await ipRepo.create({
      deviceId: ctSwitch.id,
      category: 'nat_corporate',
      address: '10.61.231.148',
      prefixOrMask: '/26',
    });

    const invDetails = await ipRepo.listDetailedByDevice(invMon.id);
    expect(invDetails[0].duplicateCountInInstallation).toBe(2);
    expect(invDetails[0].issues.some((i) => i.code === 'DUPLICATE_IP_IN_INSTALLATION')).toBe(
      true
    );

    const searchByIp = await devRepo.search({
      installationId: installation.id,
      query: '10.61.231.148',
    });
    expect(searchByIp).toHaveLength(2);
    expect(searchByIp.every((r) => r.ipBadges[0].hasWarningOrError)).toBe(true);

    const metrics = await dashRepo.getMetrics();
    expect(metrics.duplicateIpsDetected).toBe(1);
    expect(metrics.totalIpAddresses).toBe(2);
    expect(metrics.totalInterfaces).toBe(8);

    // Actualizar regla global de color para 10.61.0.0/16 y comprobar propagación
    const currentSettings = await settingsRepo.getSettings();
    const customRules = currentSettings.subnetColorRules.map((r) =>
      r.cidr === '10.61.0.0/16' ? { ...r, colorHex: '#ec4899' } : r
    );
    await settingsRepo.updateSubnetColorRules(customRules);

    const searchAfterColorUpdate = await devRepo.search({
      installationId: installation.id,
      query: '10.61.231.148',
    });
    expect(searchAfterColorUpdate[0].ipBadges[0].colorHex).toBe('#ec4899');

    testDb.close();
    await testDb.delete();
  });
});
