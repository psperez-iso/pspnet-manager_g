import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { GroupRepository } from '../../src/storage/repositories/groupRepository';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import { IpAddressRepository } from '../../src/storage/repositories/ipAddressRepository';
import { ConnectionRepository } from '../../src/storage/repositories/connectionRepository';
import {
  buildLocalDeviceControlRecord,
  getLocalDeviceAlias,
  getLocalPendingSummaries,
  markLocalDeviceSyncedInControl,
  recordLocalEditInDeviceControl,
  updateLocalDeviceAliasAndFlush,
} from '../../src/storage/multiDeviceControl';
import {
  buildLocalZipArchiveBytes,
  computeCrc32,
} from '../../src/utils/localZipArchive';
import {
  buildMasterDocumentationPackageZip,
  generateSingleDocumentExportBytes,
} from '../../src/features/exports/documentExportEngine';

describe('Fase 6 Completa (v0.6.1) — Control Multi-dispositivo, Exportación Documental Dual (Ejecutivo/Bruto) y Paquete ZIP', () => {
  it('gestiona identidad/alias de dispositivo, registra cambios pendientes y los limpia al sincronizar con JSON', async () => {
    const alias = await updateLocalDeviceAliasAndFlush('Portátil Campo Norte');
    expect(alias).toBe('Portátil Campo Norte');
    expect(getLocalDeviceAlias()).toBe('Portátil Campo Norte');

    await markLocalDeviceSyncedInControl('PSPnet_Backup_Base.json');
    expect(getLocalPendingSummaries()).toEqual([]);

    await recordLocalEditInDeviceControl('Cambio en dispositivos');
    await recordLocalEditInDeviceControl('Cambio en enlaces de red');

    const recPending = buildLocalDeviceControlRecord();
    expect(recPending.status).toBe('pending_changes');
    expect(recPending.pendingChangesCount).toBe(2);
    expect(recPending.lastLoadedJsonFile).toBe('PSPnet_Backup_Base.json');

    await markLocalDeviceSyncedInControl('PSPnet_Backup_Nuevo.json');
    const recSynced = buildLocalDeviceControlRecord();
    expect(recSynced.status).toBe('synced');
    expect(recSynced.pendingChangesCount).toBe(0);
    expect(recSynced.lastLoadedJsonFile).toBe('PSPnet_Backup_Nuevo.json');
  });

  it('construye archivos .ZIP estándar PKZIP con CRC-32 válido y genera los 9 entregables de Exportación Documental en modo Ejecutivo y Bruto', async () => {
    // 1. Verificación del empaquetador ZIP nativo y CRC-32 ("123456789" -> 0xCBF43926)
    const testBytes = new TextEncoder().encode('123456789');
    expect(computeCrc32(testBytes)).toBe(0xcbf43926);

    const sampleZip = buildLocalZipArchiveBytes([
      { path: '01_Carpeta/prueba.txt', data: testBytes },
    ]);
    // Firma PK (0x03 0x04) al inicio
    expect(sampleZip[0]).toBe(0x50);
    expect(sampleZip[1]).toBe(0x4b);
    expect(sampleZip[2]).toBe(0x03);
    expect(sampleZip[3]).toBe(0x04);

    // 2. Poblar base de datos de prueba con SET, Parque Eólico (Avifauna/Quirópteros), Armarios, IPs Local/NAT, Firewall y Enlaces
    const dbName = `test-phase6-exports-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const grpRepo = new GroupRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const ipRepo = new IpAddressRepository(testDb);
    const connRepo = new ConnectionRepository(testDb);

    const { installation: setInst } = await instRepo.create({
      name: 'SET Almudévar 220kV',
      code: 'SET-ALM',
      type: 'substation',
      location: 'Almudévar, Huesca',
      isHeaderSubstation: true,
      nominalPowerMw: 120,
    });

    const { installation: windPark } = await instRepo.create({
      name: 'PE Sierra Norte',
      code: 'PSN',
      type: 'wind',
      location: 'Almudévar, Huesca',
      nominalPowerMw: 40,
      releasedPowerMw: 39.2,
      evacuationSubstationId: setInst.id,
      turbineCount: 5,
      turbineTechnologists: ['Omterra'],
      avifaunaConfig: {
        enabled: true,
        allTurbinesAuto: true,
        autoTurbinesList: '',
        manualTurbinesList: '',
        autoTechnologist: 'DTBird',
      },
      chiropteraConfig: {
        enabled: true,
        allTurbinesAuto: true,
        autoTurbinesList: '',
        technologist: 'Biodiv',
      },
    });

    const cab = await grpRepo.create({
      installationId: windPark.id,
      name: 'Armario Rack Comunicaciones',
      type: 'cabinet',
    });

    const fw = await devRepo.create({
      installationId: windPark.id,
      groupId: cab.id,
      name: 'Firewall Fortigate',
      role: 'firewall',
      vendor: 'Fortinet',
    });

    const ppc = await devRepo.create({
      installationId: windPark.id,
      groupId: cab.id,
      natFirewallDeviceId: fw.id,
      name: 'PPC Control Planta',
      role: 'ppc',
      vendor: 'Ingeteam',
      externalAccess: true,
      incomingPorts: '502, 2404',
    });

    const localIp = await ipRepo.create({
      deviceId: ppc.id,
      category: 'local',
      address: '192.168.50.10',
      prefixOrMask: 24,
      gateway: '192.168.50.1',
      vlanId: 50,
    });

    await ipRepo.create({
      deviceId: ppc.id,
      linkedLocalIpId: localIp.id,
      category: 'nat_corporate',
      vrfScope: 'OT-RENOVABLES',
      address: '10.205.88.10',
      prefixOrMask: 28,
      gateway: '10.205.88.1',
      vlanId: 50,
    });

    await connRepo.create({
      installationId: windPark.id,
      sourceDeviceId: fw.id,
      sourcePortLabel: 'ETH 2',
      targetDeviceId: ppc.id,
      targetPortLabel: 'ETH 1',
      mediumType: 'ethernet',
      validationState: 'confirmed',
    });

    // 3. Verificar diferencia estructural entre Formato Ejecutivo (cajetín en A1 + cabecera tabla en A4 + Freeze Panes) y Formato Bruto (cabecera limpia en fila 1)
    const execInv = await generateSingleDocumentExportBytes({
      cardId: 'inventory_ip_base',
      format: 'xlsx',
      targetInstallationIds: [windPark.id],
      excelStyleMode: 'executive',
      database: testDb,
    });
    const wbExec = new ExcelJS.Workbook();
    await wbExec.xlsx.load(execInv.bytes.buffer as ArrayBuffer);
    const wsExec = wbExec.getWorksheet('Dispositivos_y_Armarios')!;
    expect(String(wsExec.getCell('A1').value)).toContain('PSPnet Manager');
    expect(String(wsExec.getRow(4).getCell(1).value)).toBe('Instalación');
    expect(wsExec.views[0]?.state).toBe('frozen');

    const rawInv = await generateSingleDocumentExportBytes({
      cardId: 'inventory_ip_base',
      format: 'xlsx',
      targetInstallationIds: [windPark.id],
      excelStyleMode: 'raw',
      database: testDb,
    });
    const wbRaw = new ExcelJS.Workbook();
    await wbRaw.xlsx.load(rawInv.bytes.buffer as ArrayBuffer);
    const wsRaw = wbRaw.getWorksheet('Dispositivos_y_Armarios')!;
    expect(String(wsRaw.getRow(1).getCell(1).value)).toBe('Instalación');
    expect(String(wsRaw.getRow(2).getCell(1).value)).toBe('PE Sierra Norte');

    // 4. Verificar vigilancia ambiental sin exposición de IPs, Matriz NAT, Mapa de Parcheo y Dossier Integral As-Built PDF
    const faunaXlsx = await generateSingleDocumentExportBytes({
      cardId: 'environmental_fauna',
      format: 'xlsx',
      targetInstallationIds: 'all',
      excelStyleMode: 'raw',
      database: testDb,
    });
    const wbFauna = new ExcelJS.Workbook();
    await wbFauna.xlsx.load(faunaXlsx.bytes.buffer as ArrayBuffer);
    const wsFauna = wbFauna.getWorksheet('Vigilancia_Ambiental')!;
    expect(wsFauna.rowCount).toBe(6); // 1 cabecera + 5 aerogeneradores con DTBird / Biodiv

    const asBuiltPdf = await generateSingleDocumentExportBytes({
      cardId: 'as_built_integral_dossier',
      format: 'pdf',
      targetInstallationIds: [windPark.id],
      excelStyleMode: 'executive',
      database: testDb,
    });
    expect(asBuiltPdf.fileName).toContain('Dossier_AsBuilt_PE_Sierra_Norte');
    expect(new TextDecoder().decode(asBuiltPdf.bytes.slice(0, 5))).toBe('%PDF-');

    // 5. Botón maestro «Descargar Paquete Completo (.zip)»
    const masterZip = await buildMasterDocumentationPackageZip({
      targetInstallationIds: 'all',
      excelStyleMode: 'executive',
      database: testDb,
    });
    // 1 Libro Maestro Consolidado (Cover + Dashboard + pestañas) + 4 base xlsx + 6 (3x2) sec2 + 2 auditoría salud + 2 dossiers As-Built (SET + PE) = 15 ficheros
    expect(masterZip.filesCount).toBe(15);
    expect(masterZip.bytes[0]).toBe(0x50);
    expect(masterZip.bytes[1]).toBe(0x4b);

    testDb.close();
    await testDb.delete();
  });
});
