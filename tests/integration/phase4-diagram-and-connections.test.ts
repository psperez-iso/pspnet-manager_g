import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import { InterfaceRepository } from '../../src/storage/repositories/interfaceRepository';
import { NetworkRepository } from '../../src/storage/repositories/networkRepository';
import { ConnectionRepository } from '../../src/storage/repositories/connectionRepository';
import { DiagramRepository } from '../../src/storage/repositories/diagramRepository';

describe('Fase 4 — Sincronización Inventario ↔ Esquema, enlaces explícitos/sugeridos y persistencia visual', () => {
  it('conserva posiciones manuales, viewport, barras VLAN, enlaces con puertos en extremos y nunca convierte sugeridos automáticamente', async () => {
    const dbName = `test-phase4-saso-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const ifaceRepo = new InterfaceRepository(testDb);
    const netRepo = new NetworkRepository(testDb);
    const connRepo = new ConnectionRepository(testDb);
    const diagRepo = new DiagramRepository(testDb);

    const { installation, primaryDiagram } = await instRepo.create({
      name: 'PE Saso Plano',
      type: 'wind',
    });

    const vlanEnel = await netRepo.create({
      installationId: installation.id,
      name: 'VLAN ENEL',
      cidr: '10.205.33.0/28',
      vlanId: 33,
    });

    const fw = await devRepo.create({
      installationId: installation.id,
      name: 'Firewall',
      role: 'firewall',
      vendor: 'Fortinet',
    });
    const fwEth1 = await ifaceRepo.create({
      deviceId: fw.id,
      name: 'Eth 1',
      kind: 'physical',
      portNumber: 1,
    });
    const fwEth3 = await ifaceRepo.create({
      deviceId: fw.id,
      name: 'Eth 3',
      kind: 'physical',
      portNumber: 3,
    });

    const opcServer = await devRepo.create({
      installationId: installation.id,
      name: 'Servidor OPC',
      role: 'server',
    });
    const swEsp = await devRepo.create({
      installationId: installation.id,
      name: 'Switch ESP',
      role: 'switch',
    });

    // Crear enlace confirmado (Firewall Eth 3 <-> Servidor OPC) y enlace sugerido (Firewall Eth 1 <-> Switch ESP)
    const confirmedLink = await connRepo.create({
      installationId: installation.id,
      sourceDeviceId: fw.id,
      sourceInterfaceId: fwEth3.id,
      targetDeviceId: opcServer.id,
      targetPortLabel: 'NIC1',
      mediumType: 'ethernet',
      validationState: 'confirmed',
    });
    expect(confirmedLink.sourcePortLabel).toBe('Eth 3');
    expect(confirmedLink.targetPortLabel).toBe('NIC1');

    const suggestedLink = await connRepo.create({
      installationId: installation.id,
      sourceDeviceId: fw.id,
      sourceInterfaceId: fwEth1.id,
      targetDeviceId: swEsp.id,
      mediumType: 'ethernet',
      validationState: 'suggested',
    });

    // Verificar que el enlace sugerido NO pasa a confirmado salvo acción explícita
    const allConnsBefore = await connRepo.listByInstallation(installation.id);
    expect(
      allConnsBefore.find((c) => c.id === suggestedLink.id)?.validationState
    ).toBe('suggested');

    await connRepo.confirmSuggestedConnection(suggestedLink.id);
    const afterConfirm = await connRepo.getById(suggestedLink.id);
    expect(afterConfirm?.validationState).toBe('confirmed');

    // Añadir barra Bus VLAN y mover nodos + guardar viewport
    const withBus = await diagRepo.addBusSegment(primaryDiagram.id, {
      networkId: vlanEnel.id,
      x: 220,
      y: 280,
      width: 680,
    });
    expect(withBus.busSegments).toHaveLength(1);
    expect(withBus.busSegments[0].color).toBe('#22c55e'); // Verde regla 10.205.0.0/16

    await diagRepo.updateNodePositions(primaryDiagram.id, [
      { entityId: fw.id, entityKind: 'device', x: 340, y: 410 },
      { entityId: opcServer.id, entityKind: 'device', x: 120, y: 410 },
    ]);
    await diagRepo.saveViewport(primaryDiagram.id, { x: -45, y: 30, zoom: 1.15 });

    // Cerrar y reabrir IndexedDB para probar persistencia visual íntegra
    testDb.close();

    const reopenedDb = new PSPnetDatabase(dbName);
    await initializeDatabase(reopenedDb);
    const diagRepo2 = new DiagramRepository(reopenedDb);
    const devRepo2 = new DeviceRepository(reopenedDb);

    const persistedDiagram = await diagRepo2.getOrCreatePrimaryDiagram(
      installation.id
    );
    expect(persistedDiagram.nodeLayouts[fw.id]).toMatchObject({
      x: 340,
      y: 410,
    });
    expect(persistedDiagram.viewport).toEqual({ x: -45, y: 30, zoom: 1.15 });
    expect(persistedDiagram.busSegments).toHaveLength(1);

    // Editar dispositivo en inventario actualiza el mismo registro que lee el esquema
    await devRepo2.update(fw.id, { name: 'Firewall Perimetral' });
    const sameRecord = await devRepo2.getById(fw.id);
    expect(sameRecord?.name).toBe('Firewall Perimetral');
    expect(persistedDiagram.nodeLayouts[fw.id].x).toBe(340);

    // Copiar y pegar desde el esquema crea nuevos registros reales en inventario con sus interfaces clonadas
    const pasted = await diagRepo2.pasteDevicesToDiagram(persistedDiagram.id, {
      copiedAt: new Date().toISOString(),
      items: [{ sourceDeviceId: fw.id, offsetX: 0, offsetY: 0 }],
    });
    expect(pasted).toHaveLength(1);
    expect(pasted[0].id).not.toBe(fw.id);
    expect(pasted[0].name).toBe('Firewall Perimetral');

    const clonedIfaces = await reopenedDb.interfaces
      .where('deviceId')
      .equals(pasted[0].id)
      .toArray();
    expect(clonedIfaces).toHaveLength(2);

    reopenedDb.close();
    await reopenedDb.delete();
  });
});
