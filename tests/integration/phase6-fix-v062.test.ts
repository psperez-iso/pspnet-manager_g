import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import {
  buildSortedTechLogoEntries,
  resolveTechLogoPreviewSpec,
} from '../../src/components/ui/TechnologistLogoIcons';
import {
  evaluateInstallationValidationChecklist,
  issueOfficialValidatedVersion,
} from '../../src/features/validation/validationDossierService';
import { buildConsolidatedMasterExcelWorkbook } from '../../src/features/exports/consolidatedMasterWorkbookBuilder';

describe('Fase 6 Fix (v0.6.2) — 4 Modos Logos Tecnólogos, Validación Inteligente con Cambios, Checklist Aprobación Individual y Libro Maestro Cover+Dashboard', () => {
  it('soporta los 4 modos de Logos de Tecnólogos (Logo 3D, Placa 3D, Logo Oficial y Personalizado conservando cambios)', () => {
    const perKeyCustom = {
      tlogo_omterra_official: 'official_flat' as const,
      tlogo_vestas_blue: '3d_plaque' as const,
    };

    // En modo Logo Oficial todos muestran official::
    expect(
      resolveTechLogoPreviewSpec(
        'tlogo_omterra_official',
        {},
        [],
        'official_flat',
        perKeyCustom
      )
    ).toBe('official::tlogo_omterra_official');

    // Al pasar a Placa 3D y volver a Personalizado, conserva exactamente los ajustes individuales guardados!
    expect(
      resolveTechLogoPreviewSpec(
        'tlogo_vestas_blue',
        {},
        [],
        '3d_logo',
        perKeyCustom
      )
    ).toBe('logo3d::tlogo_vestas_blue');

    expect(
      resolveTechLogoPreviewSpec(
        'tlogo_vestas_blue',
        {},
        [],
        'custom',
        perKeyCustom
      )
    ).toBe('plaque::tlogo_vestas_blue');

    expect(
      resolveTechLogoPreviewSpec(
        'tlogo_omterra_official',
        {},
        [],
        'custom',
        perKeyCustom
      )
    ).toBe('official::tlogo_omterra_official');

    const entries3d = buildSortedTechLogoEntries({}, {}, [], '3d_logo');
    const obs = entries3d.find((e) => e.key === 'tlogo_3d_observer');
    expect(obs).toBeDefined();
  });

  it('cambia automáticamente a Pendiente de revisión al modificar Potencia Nominal en una planta validada, muestra el diff antes->ahora y permite validar avisos individuales del checklist', async () => {
    const dbName = `test-phase6-v062-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);

    // Planta creada sin ubicación ni SET de evacuación (genera avisos en el checklist)
    const { installation: park } = await instRepo.create({
      name: 'PFV Campo Sur',
      code: 'PCS',
      type: 'pv',
      location: '',
      nominalPowerMw: 50,
      releasedPowerMw: 48,
    });

    // 1. Verificar que podemos validar/aprobar individualmente un aviso del checklist
    const initialAudit = await evaluateInstallationValidationChecklist(
      park.id,
      testDb
    );
    const masterChkBefore = initialAudit.checks.find(
      (c) => c.id === 'master_data'
    )!;
    expect(masterChkBefore.status).toBe('warning');
    expect(masterChkBefore.detailEntries.length).toBeGreaterThanOrEqual(1);

    await instRepo.setValidationChecklistItemAcknowledged(
      park.id,
      'master_data::__block__',
      true
    );

    const ackAudit = await evaluateInstallationValidationChecklist(
      park.id,
      testDb
    );
    const masterChkAfter = ackAudit.checks.find(
      (c) => c.id === 'master_data'
    )!;
    expect(masterChkAfter.status).toBe('acknowledged');
    expect(ackAudit.acknowledgedChecksCount).toBe(1);

    // 2. Emitir versión validada v1
    const v1 = await issueOfficialValidatedVersion({
      installationId: park.id,
      summaryNote: 'Validación inicial v1',
      database: testDb,
    });
    expect(v1.versionNumber).toBe(1);

    // 3. Editar un pequeño dato (Potencia Nominal de 50 a 52.5 MW) incluso enviando `status: 'validated'` como hace el formulario de edición
    const updatedPark = await instRepo.update(park.id, {
      name: 'PFV Campo Sur',
      code: 'PCS',
      type: 'pv',
      location: '',
      status: 'validated',
      nominalPowerMw: 52.5,
      releasedPowerMw: 48,
    });

    expect(updatedPark.status).toBe('pending_review');

    // 4. En la auditoría de Validación aparece automáticamente el cambio exacto respecto a v1 («50» -> «52.5»)
    const postEditAudit = await evaluateInstallationValidationChecklist(
      park.id,
      testDb
    );
    expect(postEditAudit.referenceValidatedVersion?.versionNumber).toBe(1);
    expect(postEditAudit.changesSinceValidatedVersion?.identicalToLive).toBe(
      false
    );
    expect(
      postEditAudit.changesSinceValidatedVersion?.lines.some(
        (l) => l.includes('Potencia Nominal (MW)') && l.includes('50') && l.includes('52.5')
      )
    ).toBe(true);

    // 5. Verificar generación del Libro Maestro Consolidado con Portada + Dashboard + Pestañas de datos
    const masterWb = buildConsolidatedMasterExcelWorkbook({
      scopeLabel: 'PFV Campo Sur',
      installations: [updatedPark],
      devices: [],
      ipAddresses: [],
      networks: [],
      connections: [],
      windTurbines: [],
      roleLabelResolver: (r) => String(r),
      allDataSheets: [
        {
          sheetName: 'Instalaciones_y_Parques',
          title: 'Instalaciones',
          subtitle: 'PFV Campo Sur',
          tableName: 'TblInstTest',
          columns: [{ key: 'name', header: 'Instalación', width: 24 }],
          rows: [{ name: updatedPark.name }],
        },
      ],
    });
    expect(masterWb.worksheets.map((w) => w.name)).toEqual([
      'Portada',
      'Dashboard',
      'Instalaciones_y_Parques',
    ]);

    testDb.close();
    await testDb.delete();
  });
});
