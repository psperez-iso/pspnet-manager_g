import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { GroupRepository } from '../../src/storage/repositories/groupRepository';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import { IpAddressRepository } from '../../src/storage/repositories/ipAddressRepository';
import { ConnectionRepository } from '../../src/storage/repositories/connectionRepository';
import { DiagramRepository } from '../../src/storage/repositories/diagramRepository';
import { WindTurbineRepository } from '../../src/storage/repositories/windTurbineRepository';
import { renameTechnologistGloballyInDb } from '../../src/storage/repositories/windFarmSyncHelper';
import {
  TECH_LOGO_ICON_KEYS,
  WIND_TECHNOLOGISTS,
} from '../../src/domain/models/catalogs';
import {
  buildSortedTechLogoEntries,
  resolveTechLogoPreviewSpec,
} from '../../src/components/ui/TechnologistLogoIcons';
import {
  buildInstallationTechnicalDossierWorkbook,
  compareValidatedVersionWithLive,
  deleteValidatedVersionSnapshot,
  evaluateInstallationValidationChecklist,
  issueOfficialValidatedVersion,
  listInstallationValidatedVersions,
  restoreOfficialValidatedVersion,
} from '../../src/features/validation/validationDossierService';

describe('Fase 6 (v0.6.0) — Validación Oficial, Versiones, Dossier Consolidado, Omterra, Renombrado Global y Estilo de Armarios', () => {
  it('incluye Omterra con formato dual Logo 3D / Placa 3D y borrado, renombra tecnólogos en cascada y replica estilo de armarios por esquema', async () => {
    expect(WIND_TECHNOLOGISTS).toContain('Omterra');
    expect(TECH_LOGO_ICON_KEYS).toContain('tlogo_omterra_official');
    expect(TECH_LOGO_ICON_KEYS).toContain('tlogo_omterra_dark');

    // Opción 1 por defecto: logo3d:: ; Opción 2: plaque:: ; más borrado de iconos
    expect(
      resolveTechLogoPreviewSpec('tlogo_omterra_official', {}, [], '3d_logo')
    ).toBe('logo3d::tlogo_omterra_official');
    expect(
      resolveTechLogoPreviewSpec('tlogo_omterra_official', {}, [], '3d_plaque')
    ).toBe('plaque::tlogo_omterra_official');
    expect(
      resolveTechLogoPreviewSpec(
        'tlogo_omterra_official',
        {},
        [],
        '3d_logo',
        { tlogo_omterra_official: '3d_plaque' }
      )
    ).toBe('plaque::tlogo_omterra_official');

    const withRemoved = buildSortedTechLogoEntries(
      {},
      {},
      [],
      '3d_logo',
      {},
      ['tlogo_omterra_dark']
    );
    expect(withRemoved.some((x) => x.key === 'tlogo_omterra_dark')).toBe(false);
    expect(withRemoved.some((x) => x.key === 'tlogo_omterra_official')).toBe(true);

    const dbName = `test-phase6-cascade-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const grpRepo = new GroupRepository(testDb);
    const diagRepo = new DiagramRepository(testDb);
    const wtRepo = new WindTurbineRepository(testDb);

    // Crear parque con 12 aerogeneradores Gamesa y renombrar globalmente Gamesa -> Omterra
    const { installation: park, primaryDiagram } = await instRepo.create({
      name: 'PE Monegros Norte',
      type: 'wind',
      location: 'Almudévar, Huesca',
      nominalPowerMw: 36,
      releasedPowerMw: 35,
      turbineCount: 12,
      turbineTechnologists: ['Gamesa'],
    });

    const tbsBefore = await wtRepo.listByInstallation(park.id);
    expect(tbsBefore).toHaveLength(12);
    expect(tbsBefore.every((t) => t.technologist === 'Gamesa')).toBe(true);

    const renameStats = await renameTechnologistGloballyInDb({
      category: 'wind',
      oldName: 'Gamesa',
      newName: 'Omterra',
      database: testDb,
    });
    expect(renameStats.updatedInstallations).toBe(1);
    expect(renameStats.updatedTurbines).toBe(12);

    const tbsAfter = await wtRepo.listByInstallation(park.id);
    expect(tbsAfter.every((t) => t.technologist === 'Omterra')).toBe(true);
    const parkAfter = await instRepo.getById(park.id);
    expect(parkAfter?.turbineTechnologists).toEqual(['Omterra']);

    // Estilo individual de un recuadro de armario y replicado a todos los armarios del esquema
    const cab1 = await grpRepo.create({
      installationId: park.id,
      name: 'Armario Comunicaciones',
      type: 'cabinet',
    });
    const cab2 = await grpRepo.create({
      installationId: park.id,
      name: 'Armario Control SCADA',
      type: 'cabinet',
    });

    const singleStyled = await diagRepo.updateCabinetVisualStyle(
      primaryDiagram.id,
      {
        groupId: cab1.id,
        style: { colorHex: '#10b981', borderStyle: 'solid', borderWidth: 3 },
      }
    );
    expect(singleStyled.cabinetStyles?.[cab1.id]?.colorHex).toBe('#10b981');
    expect(singleStyled.cabinetStyles?.[cab2.id]).toBeUndefined();

    const replicatedStyled = await diagRepo.updateCabinetVisualStyle(
      primaryDiagram.id,
      {
        groupId: cab1.id,
        style: { colorHex: '#0ea5e9', borderStyle: 'dotted', fillOpacityPercent: 12 },
        applyToAllGroupIds: [cab1.id, cab2.id],
      }
    );
    expect(replicatedStyled.cabinetStyles?.[cab1.id]?.colorHex).toBe('#0ea5e9');
    expect(replicatedStyled.cabinetStyles?.[cab2.id]?.colorHex).toBe('#0ea5e9');
    expect(replicatedStyled.cabinetStyles?.[cab2.id]?.borderStyle).toBe('dotted');

    testDb.close();
    await testDb.delete();
  });

  it('ejecuta el checklist pre-validación, emite versiones v1/v2, detecta cambios frente al estado actual, restaura v1 y genera el Dossier Excel multipestaña', async () => {
    const dbName = `test-phase6-dossier-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const grpRepo = new GroupRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const ipRepo = new IpAddressRepository(testDb);
    const connRepo = new ConnectionRepository(testDb);

    const { installation: setEvac } = await instRepo.create({
      name: 'SET Colectora 220kV',
      type: 'substation',
      location: 'Zaragoza (Aragón)',
      isHeaderSubstation: true,
    });

    const { installation: park } = await instRepo.create({
      name: 'PE Valdejalón',
      code: 'PVJ',
      type: 'wind',
      location: 'Épila, Zaragoza',
      nominalPowerMw: 30,
      releasedPowerMw: 29.5,
      evacuationSubstationId: setEvac.id,
      turbineCount: 4,
      turbineTechnologists: ['Omterra'],
    });

    const cab = await grpRepo.create({
      installationId: park.id,
      name: 'Armario Principal',
      type: 'cabinet',
    });

    const rtr = await devRepo.create({
      installationId: park.id,
      groupId: cab.id,
      name: 'Router Principal',
      role: 'router',
      vendor: 'Cisco',
    });
    const sw = await devRepo.create({
      installationId: park.id,
      groupId: cab.id,
      name: 'Switch Planta',
      role: 'switch',
      vendor: 'Hirschmann',
    });

    await ipRepo.create({
      deviceId: rtr.id,
      category: 'nat_corporate',
      address: '10.205.40.1',
      prefixOrMask: 28,
    });
    await ipRepo.create({
      deviceId: sw.id,
      category: 'local',
      address: '192.168.10.2',
      prefixOrMask: 24,
      gateway: '192.168.10.1',
    });

    await connRepo.create({
      installationId: park.id,
      sourceDeviceId: rtr.id,
      sourcePortLabel: 'ETH 1',
      targetDeviceId: sw.id,
      targetPortLabel: 'ETH 24',
      mediumType: 'ethernet',
      validationState: 'confirmed',
    });

    // 1. Checklist pre-validación limpio (0 errores, 0 avisos)
    const auditBefore = await evaluateInstallationValidationChecklist(
      park.id,
      testDb
    );
    expect(auditBefore.errorCount).toBe(0);
    expect(auditBefore.warningCount).toBe(0);
    expect(auditBefore.readyForCleanValidation).toBe(true);

    // 2. Emitir Versión Oficial v1
    const v1 = await issueOfficialValidatedVersion({
      installationId: park.id,
      summaryNote: 'Puesta en marcha As-Built v1',
      lockAllDiagramModes: true,
      database: testDb,
    });
    expect(v1.versionNumber).toBe(1);

    const parkAfterV1 = await instRepo.getById(park.id);
    expect(parkAfterV1?.status).toBe('validated');
    expect(parkAfterV1?.activeValidatedVersionId).toBe(v1.id);

    // Comparación inmediata con vivo: 0 diferencias
    const cmpIdentical = await compareValidatedVersionWithLive(v1.id, testDb);
    expect(cmpIdentical.identicalToLive).toBe(true);

    // 3. Añadir un dispositivo nuevo -> pasa automáticamente a `pending_review` y la comparación con v1 detecta +1 dispositivo
    const ppc = await devRepo.create({
      installationId: park.id,
      groupId: cab.id,
      name: 'PPC Planta',
      role: 'ppc',
      vendor: 'Ingeteam',
    });
    expect(ppc.name).toBe('PPC Planta');

    const parkPending = await instRepo.getById(park.id);
    expect(parkPending?.status).toBe('pending_review');

    const cmpAfterEdit = await compareValidatedVersionWithLive(v1.id, testDb);
    expect(cmpAfterEdit.identicalToLive).toBe(false);
    expect(
      cmpAfterEdit.lines.some((l) => l.includes('Dispositivos añadidos'))
    ).toBe(true);

    // 4. Emitir v2, luego restaurar v1 (y verificar que PPC Planta desaparece volviendo al estado exacto de v1)
    const v2 = await issueOfficialValidatedVersion({
      installationId: park.id,
      summaryNote: 'Ampliación PPC v2',
      database: testDb,
    });
    expect(v2.versionNumber).toBe(2);

    const allVers = await listInstallationValidatedVersions(park.id, testDb);
    expect(allVers.map((v) => v.versionNumber)).toEqual([2, 1]);

    await restoreOfficialValidatedVersion(v1.id, testDb);
    const devsAfterRestoreV1 = await devRepo.listByInstallation(park.id);
    expect(devsAfterRestoreV1.map((d) => d.name)).not.toContain('PPC Planta');
    expect(devsAfterRestoreV1).toHaveLength(2);

    // Se puede eliminar v2 porque la versión activa ahora es v1, pero NO v1 mientras está activa
    await expect(
      deleteValidatedVersionSnapshot(v1.id, testDb)
    ).rejects.toThrow();
    await deleteValidatedVersionSnapshot(v2.id, testDb);

    // 5. Generar Dossier Técnico Excel multipestaña
    const { workbook, suggestedFileName } =
      await buildInstallationTechnicalDossierWorkbook({
        installationId: park.id,
        sourceVersionId: 'live',
        database: testDb,
      });
    expect(suggestedFileName).toContain('Dossier_Tecnico_PE_Valdejal');
    expect(workbook.worksheets.map((w) => w.name)).toEqual([
      '1_Ficha_y_Auditoria',
      '2_Inventario_y_Armarios',
      '3_Direccionamiento_IP',
      '4_Matriz_Conexiones',
      '5_Aerogeneradores',
      'Historial_Versiones',
    ]);

    testDb.close();
    await testDb.delete();
  });
});
