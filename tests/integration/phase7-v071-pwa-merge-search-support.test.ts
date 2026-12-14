import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import { IpAddressRepository } from '../../src/storage/repositories/ipAddressRepository';
import { StorageMaintenanceRepository } from '../../src/storage/repositories/storageMaintenanceRepository';
import {
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_FAQ_ITEMS,
  SUPPORT_GUIDE_ARTICLES,
} from '../../src/features/support/supportKnowledgeBase';
import { buildAsBuiltIntegralDossierPdfForInstallation } from '../../src/features/exports/documentExportEngine';
import {
  ALL_COMMAND_PALETTE_KINDS,
  buildOrderedCommandPaletteResults,
} from '../../src/components/ui/GlobalCommandPaletteModal';

describe('Fase 7 Mejoras UX/Calidad (v0.7.1) — PWA Offline, Fusión Selectiva por Instalación, Soporte y Manuales PDF', () => {
  it('verifica la presencia de los artefactos PWA Offline y de los dos Manuales Oficiales en PDF con cabecera %PDF-', () => {
    const projectRoot = path.resolve(__dirname, '../..');

    const manifestPath = path.join(projectRoot, 'public/manifest.webmanifest');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    expect(manifest.display).toBe('standalone');

    const basicManualRoot = path.join(
      projectRoot,
      'manuales/Manual_Basico_Usuario_PSPnet_Manager.pdf'
    );
    const techManualRoot = path.join(
      projectRoot,
      'manuales/Manual_Tecnico_Arquitectura_PSPnet_Manager.pdf'
    );
    const basicManualPublic = path.join(
      projectRoot,
      'public/manuales/Manual_Basico_Usuario_PSPnet_Manager.pdf'
    );
    const techManualPublic = path.join(
      projectRoot,
      'public/manuales/Manual_Tecnico_Arquitectura_PSPnet_Manager.pdf'
    );

    for (const pdfPath of [
      basicManualRoot,
      techManualRoot,
      basicManualPublic,
      techManualPublic,
    ]) {
      expect(fs.existsSync(pdfPath)).toBe(true);
      const header = fs.readFileSync(pdfPath).subarray(0, 5).toString('utf-8');
      expect(header).toBe('%PDF-');
    }

    // Verificar base de conocimiento de la nueva sección Soporte
    expect(Object.keys(SUPPORT_CATEGORY_LABELS).length).toBeGreaterThanOrEqual(7);
    expect(SUPPORT_GUIDE_ARTICLES.length).toBeGreaterThanOrEqual(8);
    expect(SUPPORT_FAQ_ITEMS.length).toBeGreaterThanOrEqual(15);
  });

  it('fusiona selectivamente instalaciones elegidas desde un backup JSON sin sobrescribir ni borrar los demás parques locales', async () => {
    // Base del Ingeniero B (remota / compañero que exporta el JSON)
    const dbPeerName = `test-v071-peer-${Date.now()}`;
    const peerDb = new PSPnetDatabase(dbPeerName);
    await initializeDatabase(peerDb);

    const peerInstRepo = new InstallationRepository(peerDb);
    const peerDevRepo = new DeviceRepository(peerDb);
    const peerIpRepo = new IpAddressRepository(peerDb);
    const peerMaint = new StorageMaintenanceRepository(peerDb);

    const { installation: parkNorthPeer } = await peerInstRepo.create({
      name: 'PE Norte Compartido',
      code: 'PEN',
      type: 'wind',
      location: 'Burgos',
      nominalPowerMw: 48,
      turbineCount: 8,
      turbineTechnologists: ['Omterra'],
    });
    const swPeer = await peerDevRepo.create({
      installationId: parkNorthPeer.id,
      name: 'Switch Fibra Norte',
      role: 'switch',
    });
    await peerIpRepo.create({
      deviceId: swPeer.id,
      category: 'local',
      address: '192.168.44.2',
      prefixOrMask: 24,
    });

    const { installation: parkEastNew } = await peerInstRepo.create({
      name: 'PFV Levante Nuevo',
      code: 'PLN',
      type: 'pv',
      location: 'Murcia',
      nominalPowerMw: 30,
    });
    await peerDevRepo.create({
      installationId: parkEastNew.id,
      name: 'PPC Levante',
      role: 'ppc',
    });

    const peerSnapshotJson = JSON.stringify(await peerMaint.exportFullSnapshot());

    // Base del Ingeniero A (local): tiene su propio parque exclusivo 'PFV Sur Exclusivo Local' y una versión anterior de 'PE Norte Compartido'
    const dbLocalName = `test-v071-local-${Date.now()}`;
    const localDb = new PSPnetDatabase(dbLocalName);
    await initializeDatabase(localDb);

    const localInstRepo = new InstallationRepository(localDb);
    const localDevRepo = new DeviceRepository(localDb);
    const localMaint = new StorageMaintenanceRepository(localDb);

    // Insertar versión antigua de PE Norte Compartido con el mismo ID pero sin Switch Fibra Norte y 40 MW
    await localDb.installations.put({
      ...parkNorthPeer,
      nominalPowerMw: 40,
      updatedAt: '2025-01-01T00:00:00.000Z',
    });

    const { installation: parkSouthLocalOnly } = await localInstRepo.create({
      name: 'PFV Sur Exclusivo Local',
      code: 'PSL',
      type: 'pv',
      location: 'Sevilla',
      nominalPowerMw: 60,
    });
    await localDevRepo.create({
      installationId: parkSouthLocalOnly.id,
      name: 'Firewall Sur Intocable',
      role: 'firewall',
    });

    // 1. Previsualizar fusión
    const preview = await localMaint.previewInstallationsMergeFromSnapshot(
      peerSnapshotJson
    );
    expect(preview.totalInJson).toBe(2);
    expect(preview.localOnlyCount).toBe(1);
    expect(preview.changedOrNewCount).toBe(2);

    const entryEast = preview.entries.find(
      (e) => e.installationId === parkEastNew.id
    );
    const entryNorth = preview.entries.find(
      (e) => e.installationId === parkNorthPeer.id
    );
    expect(entryEast?.mergeState).toBe('new_in_json');
    expect(entryNorth?.mergeState).toBe('modified_in_json');

    // 2. Fusionar SÓLO 'PFV Levante Nuevo' y 'PE Norte Compartido'
    const mergeRes = await localMaint.mergeSelectedInstallationsFromSnapshot(
      peerSnapshotJson,
      [parkEastNew.id, parkNorthPeer.id]
    );
    expect(mergeRes.mergedCount).toBe(2);

    // 3. Verificar que 'PFV Sur Exclusivo Local' y su 'Firewall Sur Intocable' siguen 100 % intactos, y que los 2 parques fusionados están al día
    const allLocalInsts = await localInstRepo.listAll();
    expect(allLocalInsts).toHaveLength(3);

    const southDevs = await localDevRepo.listByInstallation(
      parkSouthLocalOnly.id
    );
    expect(southDevs.map((d) => d.name)).toEqual(['Firewall Sur Intocable']);

    const northUpdated = await localInstRepo.getById(parkNorthPeer.id);
    expect(northUpdated?.nominalPowerMw).toBe(48);
    const northDevs = await localDevRepo.listByInstallation(parkNorthPeer.id);
    expect(northDevs.map((d) => d.name)).toContain('Switch Fibra Norte');

    // 4. Verificar generación limpia de Dossier As-Built PDF tras la fusión
    const dossier = await buildAsBuiltIntegralDossierPdfForInstallation(
      parkNorthPeer.id,
      localDb
    );
    expect(new TextDecoder().decode(dossier.bytes.slice(0, 5))).toBe('%PDF-');

    peerDb.close();
    localDb.close();
    await peerDb.delete();
    await localDb.delete();
  });

  it('ordena los resultados del Buscador General priorizando 1º Instalación, 2º Dispositivos, 3º IPs y 4º Resto, y respeta los filtros por checkbox', () => {
    const sampleData = {
      installations: [
        {
          id: 'inst-1',
          name: 'PE Loma Alta',
          code: 'PLA',
          type: 'wind' as const,
          location: 'Zaragoza',
          nominalPowerMw: 45,
          notes: '',
        },
      ],
      devices: [
        {
          id: 'dev-1',
          installationId: 'inst-1',
          name: 'Switch PE Loma Alta',
          role: 'switch',
          vendor: 'Hirschmann',
          model: 'RS20',
          serialNumber: 'SN1',
          notes: '',
        },
      ],
      ipAddresses: [
        {
          id: 'ip-1',
          installationId: 'inst-1',
          deviceId: 'dev-1',
          address: '192.168.20.2',
          prefixLength: 24,
          category: 'local' as const,
        },
      ],
      windTurbines: [
        {
          id: 'tb-1',
          installationId: 'inst-1',
          turbineNumber: 'AE01',
          technologist: 'Omterra',
          model: '2.5',
          plcType: 'S7',
          swVersion: '1.0',
        },
      ],
      groups: [
        {
          id: 'grp-1',
          installationId: 'inst-1',
          name: 'Armario SET',
          notes: '',
        },
      ],
      networks: [
        {
          id: 'net-1',
          installationId: 'inst-1',
          name: 'LAN Control',
          cidr: '192.168.20.0/24',
          vlanId: 20,
        },
      ],
      resolveRoleLabel: (r: string) => r,
    };

    const orderedAll = buildOrderedCommandPaletteResults({
      ...sampleData,
      query: 'PE Loma Alta',
      enabledKinds: new Set(ALL_COMMAND_PALETTE_KINDS),
    });

    expect(orderedAll.map((r) => r.kind)).toEqual([
      'installation',
      'device',
      'ip',
      'turbine',
      'cabinet',
      'network',
    ]);

    // Si el usuario filtra marcando sólo Dispositivos e IPs en los checks:
    const filteredOnlyDevAndIp = buildOrderedCommandPaletteResults({
      ...sampleData,
      query: 'PE Loma Alta',
      enabledKinds: new Set(['device', 'ip']),
    });
    expect(filteredOnlyDevAndIp.map((r) => r.kind)).toEqual(['device', 'ip']);
  });
});
