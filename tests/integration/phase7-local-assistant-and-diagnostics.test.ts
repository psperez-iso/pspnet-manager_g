import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { GroupRepository } from '../../src/storage/repositories/groupRepository';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import { IpAddressRepository } from '../../src/storage/repositories/ipAddressRepository';
import { ConnectionRepository } from '../../src/storage/repositories/connectionRepository';
import { DiagnosticSessionRepository } from '../../src/storage/repositories/diagnosticSessionRepository';
import {
  buildGuidedDiagnosticChecklistForTarget,
  executeLocalTechnicalQuery,
  findExplicitTopologicalPath,
} from '../../src/domain/assistant/localTechnicalAssistantEngine';

describe('Fase 7 (v0.7.0) — Asistente Técnico Local Determinista y Diagnóstico Guiado Persistente', () => {
  it('clasifica respuestas epistémicamente, rechaza simular ping/Telnet y prohíbe inventar enlaces por coincidencia de subred', async () => {
    const dbName = `test-phase7-assistant-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const grpRepo = new GroupRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const ipRepo = new IpAddressRepository(testDb);
    const connRepo = new ConnectionRepository(testDb);

    const { installation: park } = await instRepo.create({
      name: 'PE Loma Alta',
      code: 'PLA',
      type: 'wind',
      location: 'Zaragoza (Aragón)',
      nominalPowerMw: 45,
      turbineCount: 6,
      turbineTechnologists: ['Omterra'],
    });

    const cab = await grpRepo.create({
      installationId: park.id,
      name: 'Armario Comunicaciones SET',
      type: 'cabinet',
    });

    const fw = await devRepo.create({
      installationId: park.id,
      groupId: cab.id,
      name: 'Firewall Cabecera',
      role: 'firewall',
      vendor: 'Fortinet',
    });
    const sw = await devRepo.create({
      installationId: park.id,
      groupId: cab.id,
      name: 'Switch Principal',
      role: 'switch',
      vendor: 'Hirschmann',
    });
    const ppc = await devRepo.create({
      installationId: park.id,
      groupId: cab.id,
      natFirewallDeviceId: fw.id,
      name: 'PPC Regulación',
      role: 'ppc',
      vendor: 'Ingeteam',
      incomingPorts: '502, 2404',
    });
    const isolatedPlc = await devRepo.create({
      installationId: park.id,
      groupId: cab.id,
      name: 'PLC Auxiliar Sin Cable',
      role: 'plc',
    });

    await ipRepo.create({
      deviceId: sw.id,
      category: 'local',
      address: '192.168.20.2',
      prefixOrMask: 24,
      gateway: '192.168.20.1',
    });
    const ppcLoc = await ipRepo.create({
      deviceId: ppc.id,
      category: 'local',
      address: '192.168.20.10',
      prefixOrMask: 24,
      gateway: '192.168.20.1',
    });
    await ipRepo.create({
      deviceId: ppc.id,
      linkedLocalIpId: ppcLoc.id,
      category: 'nat_corporate',
      vrfScope: 'VRF-OT',
      address: '10.205.77.10',
      prefixOrMask: 28,
      gateway: '10.205.77.1',
    });
    await ipRepo.create({
      deviceId: isolatedPlc.id,
      category: 'local',
      address: '192.168.20.55',
      prefixOrMask: 24,
      gateway: '192.168.20.1',
    });

    await connRepo.create({
      installationId: park.id,
      sourceDeviceId: fw.id,
      sourcePortLabel: 'ETH 1',
      targetDeviceId: sw.id,
      targetPortLabel: 'ETH 24',
      mediumType: 'ethernet',
      validationState: 'confirmed',
    });
    await connRepo.create({
      installationId: park.id,
      sourceDeviceId: sw.id,
      sourcePortLabel: 'ETH 5',
      targetDeviceId: ppc.id,
      targetPortLabel: 'ETH 1',
      mediumType: 'ethernet',
      validationState: 'confirmed',
    });

    // 1. Petición de ping activo -> NO afirma haber ejecutado ping; devuelve 'not_available' + 'registered_data' + 'recommended_check'
    const pingResp = await executeLocalTechnicalQuery({
      query: 'Ejecuta ping 10.205.77.10',
      scopedInstallationId: park.id,
      database: testDb,
    });
    expect(pingResp.blocks.some((b) => b.kind === 'not_available')).toBe(true);
    expect(
      pingResp.blocks.find((b) => b.kind === 'not_available')!.items[0]
    ).toContain('NO ejecuta');
    expect(pingResp.blocks.some((b) => b.kind === 'registered_data')).toBe(true);
    expect(pingResp.blocks.some((b) => b.kind === 'recommended_check')).toBe(true);

    // 2. Camino topológico explícito existente (Firewall Cabecera <-> PPC Regulación = 2 saltos)
    const pathOk = await executeLocalTechnicalQuery({
      query: 'Camino entre Firewall Cabecera y PPC Regulación',
      scopedInstallationId: park.id,
      database: testDb,
    });
    const calcPathBlock = pathOk.blocks.find(
      (b) => b.kind === 'calculated_result'
    );
    expect(calcPathBlock).toBeDefined();
    expect(calcPathBlock!.items).toHaveLength(2);

    // 3. Prohibición estricta de inventar enlaces por coincidencia de subred
    const allParkConns = await connRepo.listByInstallation(park.id);
    expect(
      findExplicitTopologicalPath(sw.id, isolatedPlc.id, allParkConns)
    ).toBeNull();

    const pathNoInvent = await executeLocalTechnicalQuery({
      query: 'Camino entre Switch Principal y PLC Auxiliar Sin Cable',
      scopedInstallationId: park.id,
      database: testDb,
    });
    const naBlock = pathNoInvent.blocks.find((b) => b.kind === 'not_available');
    expect(naBlock).toBeDefined();
    expect(
      naBlock!.items.some((txt) => txt.includes('NO inventa ni asume enlaces'))
    ).toBe(true);

    // 4. Búsqueda exacta de IP NAT devuelve traducción hacia IP local y Firewall asociado
    const ipQuery = await executeLocalTechnicalQuery({
      query: '10.205.77.10',
      scopedInstallationId: 'all',
      database: testDb,
    });
    const regIpBlock = ipQuery.blocks.find((b) => b.kind === 'registered_data')!;
    expect(regIpBlock.items.some((l) => l.includes('192.168.20.10'))).toBe(true);

    testDb.close();
    await testDb.delete();
  });

  it('genera árboles de diagnóstico guiado sobre datos reales y persiste sesiones, estados de pasos y conclusiones en IndexedDB', async () => {
    const dbName = `test-phase7-diagnostics-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const ipRepo = new IpAddressRepository(testDb);
    const diagSessionRepo = new DiagnosticSessionRepository(testDb);

    const { installation: park } = await instRepo.create({
      name: 'PFV Sol de Levante',
      type: 'pv',
      location: 'Villena, Alicante',
      nominalPowerMw: 25,
    });

    const rtu = await devRepo.create({
      installationId: park.id,
      name: 'RTU Telecontrol REE',
      role: 'rtu',
      vendor: 'ABB',
      incomingPorts: '2404',
      externalAccess: true,
    });

    await ipRepo.create({
      deviceId: rtu.id,
      category: 'tso_telecontrol',
      address: '10.61.100.12',
      prefixOrMask: 29,
      gateway: '10.61.100.9',
    });

    const plan = await buildGuidedDiagnosticChecklistForTarget({
      installationId: park.id,
      deviceId: rtu.id,
      presetKey: 'tso_scada_telecontrol_down',
      database: testDb,
    });
    expect(plan.checks.length).toBeGreaterThanOrEqual(4);
    expect(plan.checks.some((c) => c.title.includes('10.61.100.12'))).toBe(true);

    const session = await diagSessionRepo.create({
      installationId: park.id,
      deviceId: rtu.id,
      symptom: plan.resolvedSymptom,
      checks: plan.checks,
    });
    expect(session.sessionStatus).toBe('open');
    expect(session.checks.every((c) => c.status === 'pending')).toBe(true);

    const firstCheckId = session.checks[0].id;
    const afterStep = await diagSessionRepo.updateCheckStatus({
      sessionId: session.id,
      checkId: firstCheckId,
      status: 'ok',
      notes: 'Alimentación 24VDC verificada en armario.',
    });
    expect(afterStep.checks[0].status).toBe('ok');
    expect(afterStep.checks[0].notes).toContain('24VDC');

    const resolved = await diagSessionRepo.updateSessionResolution({
      sessionId: session.id,
      sessionStatus: 'resolved',
      resolutionSummary: 'Reiniciado puerto serie-IEC104 y restablecido enlace.',
    });
    expect(resolved.sessionStatus).toBe('resolved');
    expect(resolved.resolutionSummary).toContain('IEC104');

    const listed = await diagSessionRepo.listByInstallation(park.id);
    expect(listed).toHaveLength(1);

    await diagSessionRepo.delete(session.id);
    expect(await diagSessionRepo.listAll()).toHaveLength(0);

    testDb.close();
    await testDb.delete();
  });
});
