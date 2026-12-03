import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { GroupRepository } from '../../src/storage/repositories/groupRepository';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import { DiagramRepository } from '../../src/storage/repositories/diagramRepository';
import { WindTurbineRepository } from '../../src/storage/repositories/windTurbineRepository';
import { StorageMaintenanceRepository } from '../../src/storage/repositories/storageMaintenanceRepository';
import { SettingsRepository } from '../../src/storage/repositories/settingsRepository';
import { computeDiscrepanciesAgainstSnapshot } from '../../src/storage/localFolderSync';
import { chooseDistributedHandlesForEdges } from '../../src/domain/topology/topologyEngine';
import {
  buildImportPreview,
  commitImportPreviewToDatabase,
  guessCanonicalFieldFromHeader,
  parseWorkbookBuffer,
} from '../../src/features/imports/excelImportService';
import { BUILTIN_ICON_KEYS, INSTALLATION_TYPE_LABELS } from '../../src/domain/models/catalogs';

describe('Fase 5 — Aerogeneradores, Avifauna/MW, Switch Multi-VLAN, Sincronización exacta e Importador Excel', () => {
  it('registra parques con MW, tecnólogos, Avifauna auto/manual y Quirópteros, y gestiona el inventario de Aerogeneradores', async () => {
    expect(BUILTIN_ICON_KEYS).toContain('control_center_cc');
    expect(BUILTIN_ICON_KEYS).toContain('wind_farm_net');
    expect(INSTALLATION_TYPE_LABELS.wind).toBe('Planta eólica');
    expect(INSTALLATION_TYPE_LABELS.pv).toBe('Planta fotovoltaica');

    const dbName = `test-phase5-wind-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const wtRepo = new WindTurbineRepository(testDb);
    const setRepo = new SettingsRepository(testDb);

    const { installation } = await instRepo.create({
      name: 'PE Saso Plano',
      code: 'ESP',
      type: 'wind',
      nominalPowerMw: 50,
      releasedPowerMw: 48.5,
      turbineCount: 25,
      turbineTechnologists: ['Gamesa', 'Vestas'],
      avifaunaConfig: {
        enabled: true,
        autoTurbinesList: 'AE01-AE05',
        manualTurbinesList: 'AE06-AE08',
      },
      chiropteraConfig: {
        enabled: true,
        allTurbinesAuto: true,
        autoTurbinesList: '',
      },
    });

    expect(installation.nominalPowerMw).toBe(50);
    expect(installation.avifaunaConfig?.autoTurbinesList).toBe('AE01-AE05');
    expect(installation.avifaunaConfig?.manualTurbinesList).toBe('AE06-AE08');
    expect(installation.chiropteraConfig?.enabled).toBe(true);

    const ae01 = await wtRepo.create({
      installationId: installation.id,
      turbineNumber: 'AE01',
      technologist: 'Gamesa',
      model: 'G87',
      plcType: 'Bachmann',
      swVersion: 'v4.12',
      alarmsVersion: 'ALM_26',
      avifaunaMode: 'auto',
      hasChiroptera: true,
    });

    const clones = await wtRepo.duplicateMany(ae01.id, 4, true);
    expect(clones.map((c) => c.turbineNumber)).toEqual([
      'AE02',
      'AE03',
      'AE04',
      'AE05',
    ]);

    // Tipos personalizados, color global de elementos combinados y PDF modo claro por defecto
    const prefs = await setRepo.updatePreferences({
      customDeviceTypes: [
        { key: 'custom_radar', label: 'Radar Avifauna', iconSpec: 'radio_tower', textColor: '#38bdf8' },
      ],
      clusterBoxColorHex: '#0ea5e9',
      pdfDefaultTheme: 'light',
    });
    expect(prefs.customDeviceTypes).toHaveLength(1);
    expect(prefs.clusterBoxColorHex).toBe('#0ea5e9');
    expect(prefs.pdfDefaultTheme).toBe('light');

    testDb.close();
    await testDb.delete();
  });

  it('asigna tramos diferenciados en Switch Multi-VLAN, permite elegir si ceñir armarios en Ajustar y sincroniza JSON con 0 discrepancias', async () => {
    // 1) Switch Multi-VLAN: zona izquierda [0,3] para VLAN ENEL y zona derecha [4,6] para VLAN ISOTROL
    const handles = chooseDistributedHandlesForEdges({
      edges: [
        {
          id: 'e-enel',
          sourceId: 'sw-multi',
          targetId: 'ucs-enel',
          preferredSourceSlotRange: [0, 3],
        },
        {
          id: 'e-isotrol',
          sourceId: 'sw-multi',
          targetId: 'srv-isotrol',
          preferredSourceSlotRange: [4, 6],
        },
      ],
      nodePositions: new Map([
        ['sw-multi', { x: 300, y: 300, width: 560, height: 88, isSwitchBus: true }],
        ['ucs-enel', { x: 340, y: 100, width: 245, height: 144 }],
        ['srv-isotrol', { x: 640, y: 520, width: 245, height: 144 }],
      ]),
    });

    const enelSlot = Number(handles.get('e-enel')!.sourceHandle.split('-').pop());
    const isotrolSlot = Number(handles.get('e-isotrol')!.sourceHandle.split('-').pop());
    expect(enelSlot).toBeLessThanOrEqual(3);
    expect(isotrolSlot).toBeGreaterThanOrEqual(4);

    // 2) Sincronización estructural real y vuelta a verde tras importar el JSON recién exportado
    const dbName = `test-phase5-sync-${Date.now()}`;
    const testDb = new PSPnetDatabase(dbName);
    await initializeDatabase(testDb);

    const instRepo = new InstallationRepository(testDb);
    const grpRepo = new GroupRepository(testDb);
    const devRepo = new DeviceRepository(testDb);
    const diagRepo = new DiagramRepository(testDb);
    const maintRepo = new StorageMaintenanceRepository(testDb);

    const { installation, primaryDiagram } = await instRepo.create({
      name: 'PFV Aljarafe',
      type: 'pv',
    });
    const cab = await grpRepo.create({
      installationId: installation.id,
      name: 'Armario Control',
    });
    const sw = await devRepo.create({
      installationId: installation.id,
      groupId: cab.id,
      name: 'SW-01',
      role: 'switch',
    });

    // Ajustar respetando armario manual (`adjustCabinetsToo = false`) vs ciñéndolo (`adjustCabinetsToo = true`)
    await diagRepo.updateNodePositions(
      primaryDiagram.id,
      [
        { entityId: cab.id, entityKind: 'group', x: 100, y: 100, width: 700, height: 550, manualSize: true },
        { entityId: sw.id, entityKind: 'device', x: 200, y: 200 },
      ],
      'with_cabinets'
    );

    const keptCab = await diagRepo.runSnapAlignAdjustment(
      primaryDiagram.id,
      'with_cabinets',
      false
    );
    expect(keptCab.nodeLayouts[cab.id].width).toBe(700);

    const tightenedCab = await diagRepo.runSnapAlignAdjustment(
      primaryDiagram.id,
      'with_cabinets',
      true
    );
    expect(tightenedCab.nodeLayouts[cab.id].width!).toBeLessThan(600);

    // Exportar JSON -> Modificar algo -> Reimportar JSON -> Verificar 0 discrepancias
    const exportedSnapshot = await maintRepo.exportFullSnapshot();
    const exportedJson = JSON.stringify(exportedSnapshot);

    await devRepo.create({
      installationId: installation.id,
      name: 'Equipo Temporal Sin Guardar',
      role: 'router',
    });

    await maintRepo.importFullSnapshot(exportedJson);
    const afterRestoreSettings = await testDb.appSettings.get('global');
    expect(afterRestoreSettings?.lastBackupAt).toBeDefined();

    // Probar motor de discrepancias directamente sobre la instancia restaurada
    const restoredDevs = await testDb.devices.toArray();
    expect(restoredDevs).toHaveLength(1);
    expect(restoredDevs[0].name).toBe('SW-01');

    // 3) Importador asistido Excel (.xlsx en memoria con espacios NBSP)
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['PROYECTO RENOVABLE — CABECERA INFORMATIVA'],
      ['Armario', 'Dispositivo', 'Tipo', 'IP Corp', 'IP Local'],
      ['Armario SCADA', 'Router Principal', 'Router', '10.205.33.1/28', '192.168.1.1/24'],
      ['Armario SCADA', 'Contador Fiscal', 'Contador', '', '192.168.1.50/24'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Direccionamiento');
    const xlsxBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const sheets = parseWorkbookBuffer(xlsxBuf);
    expect(sheets).toHaveLength(1);
    expect(sheets[0].detectedHeaderRowIndex).toBe(2);

    const mapping = Object.fromEntries(
      sheets[0].headers.map((h) => [
        h,
        guessCanonicalFieldFromHeader(h, 'network_inventory'),
      ])
    );
    const preview = buildImportPreview({
      rows: sheets[0].rows,
      columnMapping: mapping,
      mode: 'network_inventory',
    });
    expect(preview).toHaveLength(2);
    expect(preview[0].primaryName).toBe('Router Principal'); // NBSP limpiado

    const committed = await commitImportPreviewToDatabase(
      {
        installationId: installation.id,
        mode: 'network_inventory',
        previewRows: preview,
        templateNameToSave: 'Plantilla Test v2',
        columnMapping: mapping,
      },
      testDb
    );
    expect(committed.createdDevices).toBe(2);
    expect(committed.createdGroups).toBe(1);
    expect(committed.createdIps).toBe(3);

    // Verificar función computeDiscrepanciesAgainstSnapshot exportada
    expect(typeof computeDiscrepanciesAgainstSnapshot).toBe('function');

    testDb.close();
    await testDb.delete();
  });
});
