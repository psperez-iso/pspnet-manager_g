import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { GroupRepository } from '../../src/storage/repositories/groupRepository';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import { DashboardRepository } from '../../src/storage/repositories/dashboardRepository';
import { generateId, nowIso } from '../../src/utils/id';

describe('Fase 2 — Instalaciones, ubicaciones/grupos e inventario de dispositivos', () => {
  it('soporta ficha ampliable de instalaciones, filtros y degradación automática desde Validado', async () => {
    const dbName = `test-phase2-inst-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);

    const { installation } = await instRepo.create({
      name: 'PV Aljarafe',
      code: 'ALJ-01',
      type: 'pv',
      location: 'Sevilla',
      status: 'validated',
      customFields: {
        'Potencia MW': '50',
        Promotor: 'Enel Green Power',
      },
    });

    const versionsAfterCreate = await testDb.validationVersions
      .where('installationId')
      .equals(installation.id)
      .toArray();
    expect(versionsAfterCreate).toHaveLength(1);
    expect(installation.activeValidatedVersionId).toBe(versionsAfterCreate[0].id);

    // Filtrar por campo ampliable sin tildes/mayúsculas
    const foundByCustom = await instRepo.listSummaries({ query: 'enel green' });
    expect(foundByCustom).toHaveLength(1);
    expect(foundByCustom[0].installation.id).toBe(installation.id);

    // Editar datos maestros de una instalación validada la pasa a pending_review conservando snapshot
    const updated = await instRepo.update(installation.id, {
      location: 'Aljarafe, Sevilla',
      customFields: {
        'Potencia MW': '52.5',
        Promotor: 'Enel Green Power',
        Operador: 'Centro Control Renovables',
      },
    });

    expect(updated.status).toBe('pending_review');
    expect(updated.activeValidatedVersionId).toBe(versionsAfterCreate[0].id);
    expect(updated.customFields['Potencia MW']).toBe('52.5');
    expect(updated.customFields.Operador).toBe('Centro Control Renovables');

    testDb.close();
    await testDb.delete();
  });

  it('permite múltiples dispositivos con idéntico nombre en el mismo parque y armario usando UUIDs estables', async () => {
    const dbName = `test-phase2-dups-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const groupRepo = new GroupRepository(testDb);
    const devRepo = new DeviceRepository(testDb);

    const { installation } = await instRepo.create({
      name: 'PV Aljarafe',
      type: 'pv',
    });

    const metersCabinet = await groupRepo.create({
      installationId: installation.id,
      name: 'S/S-FMeters-Cabinet',
      type: 'cabinet',
    });

    const rtu1 = await devRepo.create({
      installationId: installation.id,
      groupId: metersCabinet.id,
      name: 'RTU Meters',
      role: 'plc_rtu_ucs',
      vendor: 'Supplier',
      serialNumber: 'SN-5395',
      customFields: { Cabina: 'PRINCIPAL' },
    });

    const rtu2 = await devRepo.create({
      installationId: installation.id,
      groupId: metersCabinet.id,
      name: 'RTU Meters',
      role: 'plc_rtu_ucs',
      vendor: 'Supplier',
      serialNumber: 'SN-5396',
      customFields: { Cabina: 'REDUNDANTE' },
    });

    const rtu3Cloned = await devRepo.duplicate(rtu1.id);

    expect(rtu1.id).not.toBe(rtu2.id);
    expect(rtu3Cloned.id).not.toBe(rtu1.id);
    expect(rtu3Cloned.serialNumber).toBeUndefined();
    expect(rtu3Cloned.customFields.Cabina).toBe('PRINCIPAL');

    const results = await devRepo.search({ installationId: installation.id });
    expect(results).toHaveLength(3);
    expect(results.every((item) => item.duplicateNameCount === 3)).toBe(true);

    // Borrar uno de los homónimos conserva intactos los otros dos
    await devRepo.deleteCascade(rtu2.id);
    const afterDelete = await devRepo.search({ installationId: installation.id });
    expect(afterDelete).toHaveLength(2);
    expect(afterDelete.map((r) => r.device.id).sort()).toEqual(
      [rtu1.id, rtu3Cloned.id].sort()
    );

    testDb.close();
    await testDb.delete();
  });

  it('gestiona jerarquía de grupos y de dispositivos anfitrión (parentDeviceId) impidiendo ciclos y protegiendo hijos al borrar', async () => {
    const dbName = `test-phase2-relations-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const groupRepo = new GroupRepository(testDb);
    const devRepo = new DeviceRepository(testDb);

    const { installation } = await instRepo.create({
      name: 'PE Saso Plano',
      type: 'wind',
    });

    const substationGrp = await groupRepo.create({
      installationId: installation.id,
      name: 'Subestación SET',
      type: 'substation',
    });

    const scadaCabinet = await groupRepo.create({
      installationId: installation.id,
      parentId: substationGrp.id,
      name: 'Armario Servidores',
      type: 'cabinet',
    });

    // Impedir ciclo entre grupos (substationGrp -> scadaCabinet -> substationGrp)
    await expect(
      groupRepo.update(substationGrp.id, { parentId: scadaCabinet.id })
    ).rejects.toThrow(/referencia circular/);

    // Crear servidor físico anfitrión y máquinas virtuales / gestión hijas
    const hostServer = await devRepo.create({
      installationId: installation.id,
      groupId: scadaCabinet.id,
      name: 'Servidor ESP V4',
      role: 'server',
      vendor: 'Fujitsu',
    });

    const hypervisor = await devRepo.create({
      installationId: installation.id,
      groupId: scadaCabinet.id,
      parentDeviceId: hostServer.id,
      name: 'Servidor V4 Hyper-V',
      role: 'hypervisor',
      isVirtual: true,
    });

    const vmCore = await devRepo.create({
      installationId: installation.id,
      groupId: scadaCabinet.id,
      parentDeviceId: hypervisor.id,
      name: 'Servidor V4 VM Core',
      role: 'vm',
      isVirtual: true,
    });

    // Impedir auto-referencia y ciclos en parentDeviceId (host -> vmCore -> hypervisor -> host)
    await expect(
      devRepo.update(hostServer.id, { parentDeviceId: hostServer.id })
    ).rejects.toThrow(/anfitrión de sí mismo/);

    await expect(
      devRepo.update(hostServer.id, { parentDeviceId: vmCore.id })
    ).rejects.toThrow(/ciclo/);

    // Eliminar grupo intermedio NO borra dispositivos y reasigna hijos
    await groupRepo.deleteSafe(substationGrp.id);
    const updatedCabinet = await groupRepo.getById(scadaCabinet.id);
    expect(updatedCabinet?.parentId).toBeUndefined();

    await groupRepo.deleteSafe(scadaCabinet.id);
    const hostAfterGroupDelete = await devRepo.getById(hostServer.id);
    expect(hostAfterGroupDelete).toBeDefined();
    expect(hostAfterGroupDelete?.groupId).toBeUndefined();

    // Eliminar el servidor anfitrión desvincula a su hijo inmediato sin borrarlo
    await devRepo.deleteCascade(hostServer.id);
    const hypervisorAfterHostDelete = await devRepo.getById(hypervisor.id);
    expect(hypervisorAfterHostDelete).toBeDefined();
    expect(hypervisorAfterHostDelete?.parentDeviceId).toBeUndefined();

    testDb.close();
    await testDb.delete();
  });

  it('permite ocultar/mostrar dispositivos sin perder datos, filtra multicriterio y limpia dependencias al borrar', async () => {
    const dbName = `test-phase2-visibility-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const dashRepo = new DashboardRepository(testDb);

    const { installation } = await instRepo.create({
      name: 'Planta BESS Norte',
      type: 'bess',
    });

    const swMain = await devRepo.create({
      installationId: installation.id,
      name: 'SW-Core-01',
      role: 'switch',
      vendor: 'Cisco',
      serialNumber: 'FTX999',
      customFields: { Firmware: 'IOS-XE 17.9' },
    });

    const reserveDev = await devRepo.create({
      installationId: installation.id,
      name: 'Reserva',
      role: 'reserve',
      vendor: 'N/A',
      isHidden: true,
    });

    // Asociar registro IP e interfaz simulada a swMain para verificar limpieza en cascada
    const now = nowIso();
    const ifaceId = generateId();
    await testDb.interfaces.add({
      id: ifaceId,
      deviceId: swMain.id,
      installationId: installation.id,
      name: 'ETH1',
      kind: 'physical',
      hidden: false,
      notes: '',
      createdAt: now,
      updatedAt: now,
    });
    await testDb.ipAddresses.add({
      id: generateId(),
      installationId: installation.id,
      deviceId: swMain.id,
      interfaceId: ifaceId,
      category: 'local',
      address: '10.205.33.8',
      ipInt: 181215496,
      prefixLength: 28,
      notes: '',
      createdAt: now,
      updatedAt: now,
    });

    // Verificar métricas de visibles vs ocultos
    const metrics1 = await dashRepo.getMetrics();
    expect(metrics1.totalDevices).toBe(1);
    expect(metrics1.hiddenDevices).toBe(1);

    // Filtros de visibilidad y búsqueda por IP / campo ampliable
    const visibleOnly = await devRepo.search({
      installationId: installation.id,
      visibility: 'visible_only',
    });
    expect(visibleOnly).toHaveLength(1);
    expect(visibleOnly[0].device.id).toBe(swMain.id);

    const hiddenOnly = await devRepo.search({
      installationId: installation.id,
      visibility: 'hidden_only',
    });
    expect(hiddenOnly).toHaveLength(1);
    expect(hiddenOnly[0].device.id).toBe(reserveDev.id);

    const byCustomField = await devRepo.search({
      query: 'ios-xe 17.9',
      visibility: 'all',
    });
    expect(byCustomField).toHaveLength(1);
    expect(byCustomField[0].device.id).toBe(swMain.id);

    const byIp = await devRepo.search({
      query: '10.205.33.8',
      visibility: 'all',
    });
    expect(byIp).toHaveLength(1);

    // Mostrar el dispositivo oculto
    await devRepo.setHidden(reserveDev.id, false);
    const metrics2 = await dashRepo.getMetrics();
    expect(metrics2.totalDevices).toBe(2);
    expect(metrics2.hiddenDevices).toBe(0);

    // Borrado en cascada limpia interfaces e IPs huérfanas
    await devRepo.deleteCascade(swMain.id);
    expect(await testDb.interfaces.where('deviceId').equals(swMain.id).count()).toBe(0);
    expect(await testDb.ipAddresses.where('deviceId').equals(swMain.id).count()).toBe(0);

    testDb.close();
    await testDb.delete();
  });
});
