import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { buildLocalZipArchiveBytes } from '../../src/utils/localZipArchive';
import { parsePrefixOrMask, recoverExcelDotStrippedIpv4, sortByCorporateTechnicalIpv4Priority } from '../../src/domain/ipv4/ipv4Engine';
import { DeviceRepository } from '../../src/storage/repositories/deviceRepository';
import { buildSharedIpConflictGroups } from '../../src/features/diagrams/SharedIpConflictsModal';
import { chooseDistributedHandlesForEdges, type PerimeterSide } from '../../src/domain/topology/topologyEngine';
import { ConnectionRepository } from '../../src/storage/repositories/connectionRepository';
import { DiagramRepository } from '../../src/storage/repositories/diagramRepository';
import { IpAddressRepository } from '../../src/storage/repositories/ipAddressRepository';
import { SettingsRepository } from '../../src/storage/repositories/settingsRepository';
import {
  CABLE_PORT_TYPES,
  DEVICE_ROLE_LABELS,
  REALISTIC_ICON_KEYS,
  TECH_LOGO_ICON_KEYS,
} from '../../src/domain/models/catalogs';
import {
  inspectExternalDocumentStructure,
  normalizeCanonicalInstallationName,
  parseExternalDocumentToDraft,
  splitDraftDeviceIpsIndividually,
} from '../../src/features/imports/externalDiagramParser';
import {
  buildFilledInstallationTemplateFromDraft,
  buildFilledNetworkTemplateFromDraft,
  CREATE_NEW_INSTALLATION_TARGET,
  importDraftDirectlyToInstallation,
} from '../../src/features/imports/smartTemplateConverterService';
import {
  applyNetworkSmartDiffPlan,
  buildInstallationsDiffPlan,
  buildNetworkSmartDiffPlan,
  detectTemplateKindFromSheet,
  upgradeLegacyTemplateWorkbookAndLegend,
} from '../../src/features/imports/smartTemplatesService';

describe('Fase 8 Sublote 8.1 — Plantillas Inteligentes: Analizador Multi-Formato y Generador de Plantillas Oficiales Rellenas', () => {
  it('normaliza prefijos canónicos PE / PFV / SET según la tecnología de la instalación', () => {
    expect(normalizeCanonicalInstallationName('PV ALJARAFE', 'pv')).toBe(
      'PFV ALJARAFE'
    );
    expect(
      normalizeCanonicalInstallationName('P.E. Peña Forcada', 'wind')
    ).toBe('PE Peña Forcada');
    expect(
      normalizeCanonicalInstallationName('Subestación Guadaira', 'substation')
    ).toBe('SET Guadaira');
  });

  it('analiza un libro Excel externo multi-pestaña (con subtabla de subredes y subtabla de equipos + NAT EXP/TSO) y genera plantillas oficiales válidas sin errores', async () => {
    const wb = XLSX.utils.book_new();

    const coverRows = [
      ['Doc. No:', 'GRE.001'],
      ['Document Name: IP Address Map - ALJARAFE'],
      ['PROJECT: PV ALJARAFE'],
    ];
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(coverRows),
      'COVER'
    );

    const dataRows = [
      ['Legend', 'By supplier'],
      [],
      ['Subsystem', 'SUBNET NAME', 'Subnet', 'Gateway', 'VLAN ID'],
      [
        'Plant SCADA Network',
        'LAN_SC_ALJ',
        '172.16.208.0/24',
        '172.16.208.254',
        '208',
      ],
      [
        'SUBSTATION',
        'SUBST_IEDs',
        '172.16.172.0/22',
        '172.16.172.254',
        '172',
      ],
      [],
      [
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        'EXP',
        '',
        'TSO/LCR - Telecontrol',
        '',
      ],
      [
        'Rev',
        'Location',
        'Device',
        'IP equipment',
        'SUBNET NAME',
        'Supplier',
        'Gateway',
        'Subnet',
        'IP Address',
        'Mask',
        'IP Address',
        'Mask',
      ],
      [
        '0',
        'S/S-UCS_IEDs-Cabinet',
        'Substation control Unit -A',
        '172.16.172.12',
        'SUBST_IEDs',
        'GE/SIEMSA',
        '172.16.172.254',
        '172.16.172.0/22',
        '10.61.231.173',
        '/26',
        '10.61.195.71',
        '/27',
      ],
      [
        '1',
        'S/S-SCADA-Cabinet',
        'SCADA A',
        '172.16.208.11',
        'LAN_SC_ALJ',
        'SDI',
        '172.16.208.254',
        '255.255.255.0',
        '10.61.231.168',
        '/26',
        '',
        '',
      ],
      [
        '1',
        'CT1',
        'CT1 SWITCH',
        '172.16.208.21',
        'LAN_SC_ALJ',
        'Moxa',
        '172.16.208.254',
        '255.255.255.0',
        '10.61.231.150',
        '/26',
        '',
        '',
      ],
      [
        '1',
        'S/S-SCADA-Cabinet',
        'RESERVED',
        '172.16.208.18',
        'LAN_SC_ALJ',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ],
    ];
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(dataRows),
      'IP Equipment List Template'
    );

    const xlsxArray = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const bytes = new Uint8Array(xlsxArray);

    const inspection = await inspectExternalDocumentStructure(
      'Plantilla_Direccionamiento_AljarafePS_v6.xlsx',
      bytes
    );
    expect(inspection.format).toBe('excel');
    expect(inspection.sections).toHaveLength(2);
    expect(inspection.sections[0].selectedByDefault).toBe(false); // COVER desmarcada
    expect(inspection.sections[1].selectedByDefault).toBe(true);

    const draft = await parseExternalDocumentToDraft({
      fileName: 'Plantilla_Direccionamiento_AljarafePS_v6.xlsx',
      bytes,
      selectedSectionIds: ['IP Equipment List Template'],
    });

    expect(draft.installationKind).toBe('pv');
    expect(draft.installationName).toBe('PFV ALJARAFE');
    expect(draft.installationNameDetected).toBe(true);
    expect(draft.networks.length).toBeGreaterThanOrEqual(2);
    expect(draft.devices).toHaveLength(3); // RESERVED omitido
    expect(draft.detectedCtCount).toBe(1);

    // Generar Plantilla Oficial de Instalación Solar FV y validar con el motor oficial de la app
    const testDb = new PSPnetDatabase(`test-p8-excel-${Date.now()}`);
    await initializeDatabase(testDb);

    const filledInst = await buildFilledInstallationTemplateFromDraft(draft);
    const parsedInstWb = XLSX.read(filledInst.bytes, { type: 'array' });
    const instSheetName = parsedInstWb.SheetNames[0];
    const instJson = XLSX.utils.sheet_to_json<Record<string, string>>(
      parsedInstWb.Sheets[instSheetName],
      { defval: '', raw: false }
    );
    const detectedInstKind = detectTemplateKindFromSheet(
      instSheetName,
      Object.keys(instJson[0])
    );
    expect(detectedInstKind).toEqual({ family: 'installations', kind: 'pv' });

    const instPlan = await buildInstallationsDiffPlan(instJson, 'pv', testDb);
    expect(instPlan.entries).toHaveLength(1);
    expect(instPlan.entries[0].validationErrors).toEqual([]);

    // Generar Plantilla Oficial de Red y validar con buildNetworkSmartDiffPlan
    const filledNet = await buildFilledNetworkTemplateFromDraft(draft);
    const parsedNetWb = XLSX.read(filledNet.bytes, { type: 'array' });
    const netSheetName = parsedNetWb.SheetNames[0];
    const netJson = XLSX.utils.sheet_to_json<Record<string, string>>(
      parsedNetWb.Sheets[netSheetName],
      { defval: '', raw: false }
    );
    const netPlan = await buildNetworkSmartDiffPlan({
      rows: netJson,
      newInstallationName: draft.installationName,
      database: testDb,
    });
    expect(netPlan.entries).toHaveLength(3);
    for (const entry of netPlan.entries) {
      expect(entry.validationErrors).toEqual([]);
    }
  });

  it('extrae páginas XML de Visio (.vsdx), agrupa armarios espacialmente, permite separar individualmente un equipo multi-IP y vuelca a una instalación existente', async () => {
    const encoder = new TextEncoder();
    const pagesXml = `<?xml version="1.0" encoding="utf-8"?>
      <Pages>
        <Page ID="1" Name="Página-1" NameU="Page-1"/>
        <Page ID="2" Name="Página-2" NameU="Page-2"/>
      </Pages>`;

    const page1Xml = `<?xml version="1.0" encoding="utf-8"?>
      <PageContents>
        <Shapes>
          <Shape ID="10" NameU="Title"><Cell N="PinX" V="8.4"/><Cell N="PinY" V="0.7"/><Text>PE PEÑA FORCADA</Text></Shape>
          <Shape ID="11" NameU="Cab1"><Cell N="PinX" V="3.2"/><Cell N="PinY" V="4.3"/><Text>ARMARIO EGPE</Text></Shape>
          <Shape ID="12" NameU="Cab2"><Cell N="PinX" V="7.8"/><Cell N="PinY" V="5.4"/><Text>ARMARIO ISOTROL</Text></Shape>
          <Shape ID="13" NameU="Ethernet.1"><Cell N="PinX" V="5.0"/><Cell N="PinY" V="3.4"/><Text>SWITCH PEÑA FORCADA 10.205.19.64 /28</Text></Shape>
          <Shape ID="14" NameU="Server.1"><Cell N="PinX" V="3.5"/><Cell N="PinY" V="3.6"/><Text>UCS
10.205.19.75</Text></Shape>
          <Shape ID="15" NameU="Server.2"><Cell N="PinX" V="7.6"/><Cell N="PinY" V="4.7"/><Text>RTU Isotrol
Física: 10.205.19.78
MV Core: 10.205.19.74
iRMC: 10.205.19.72</Text></Shape>
          <Shape ID="16" NameU="Port1"><Cell N="PinX" V="4.8"/><Cell N="PinY" V="3.5"/><Text>ETH06</Text></Shape>
        </Shapes>
      </PageContents>`;

    const page2Xml = `<?xml version="1.0" encoding="utf-8"?>
      <PageContents>
        <Shapes>
          <Shape ID="20" NameU="Other"><Cell N="PinX" V="2.0"/><Cell N="PinY" V="2.0"/><Text>SWITCH OTRO PARQUE 10.205.99.1</Text></Shape>
        </Shapes>
      </PageContents>`;

    const vsdxBytes = buildLocalZipArchiveBytes([
      { path: 'visio/pages/pages.xml', data: encoder.encode(pagesXml) },
      { path: 'visio/pages/page1.xml', data: encoder.encode(page1Xml) },
      { path: 'visio/pages/page2.xml', data: encoder.encode(page2Xml) },
    ]);

    const inspection = await inspectExternalDocumentStructure(
      'EGPE_EPF_EsquemaDeRed_R04.vsdx',
      vsdxBytes
    );
    expect(inspection.format).toBe('visio_vsdx');
    expect(inspection.sections).toHaveLength(2);

    // Analizar exclusivamente Página-1 (sin mezclar Página-2)
    let draft = await parseExternalDocumentToDraft({
      fileName: 'EGPE_EPF_EsquemaDeRed_R04.vsdx',
      bytes: vsdxBytes,
      selectedSectionIds: ['page1.xml'],
    });

    expect(draft.installationName).toBe('PE PEÑA FORCADA');
    expect(draft.cabinets.map((c) => c.name)).toContain('ARMARIO EGPE');
    expect(draft.cabinets.map((c) => c.name)).toContain('ARMARIO ISOTROL');

    const rtuDev = draft.devices.find((d) => d.name === 'RTU Isotrol');
    expect(rtuDev).toBeDefined();
    expect(rtuDev!.ips).toHaveLength(3);
    expect(rtuDev!.canSplitIndividually).toBe(true);

    // Separar INDIVIDUALMENTE solo la RTU Isotrol en Física, MV Core e iRMC
    const countBefore = draft.devices.length;
    draft = splitDraftDeviceIpsIndividually(draft, rtuDev!.id);
    expect(draft.devices.length).toBe(countBefore + 2);
    expect(
      draft.devices.some(
        (d) => d.name === 'RTU Isotrol (iRMC)' && d.role === 'bmc_irmc'
      )
    ).toBe(true);
    expect(
      draft.devices.some(
        (d) => d.name === 'RTU Isotrol (MV Core)' && d.role === 'vm'
      )
    ).toBe(true);

    // Volcar directamente a una instalación previamente creada
    const testDb = new PSPnetDatabase(`test-p8-vsdx-${Date.now()}`);
    await initializeDatabase(testDb);
    const instRepo = new InstallationRepository(testDb);
    const createdInst = await instRepo.create({
      name: 'PE Peña Forcada',
      code: 'EPF',
      type: 'wind',
      location: 'A Coruña',
      status: 'in_preparation',
      turbineCount: 10,
      turbineTechnologists: ['Gamesa'],
      notes: '',
      customFields: {},
    });

    const res = await importDraftDirectlyToInstallation({
      draft,
      installationId: createdInst.installation.id,
      createDetectedLinks: true,
      database: testDb,
    });

    expect(res.cabinetsCreated).toBe(2);
    expect(res.networksCreated).toBe(1);
    expect(res.devicesCreated).toBeGreaterThanOrEqual(4);
    expect(res.ipsCreated).toBe(4);
  });

  it('emite aviso explícito de margen de error OCR cuando el archivo es una imagen', async () => {
    const fakeJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const inspection = await inspectExternalDocumentStructure(
      'Plano_Campo_Foto.jpg',
      fakeJpg
    );
    expect(inspection.format).toBe('image');
    expect(inspection.requiresOcrWarning).toBe(true);
    expect(inspection.warnings[0]).toMatch(/puede cometer errores/i);
  });

  it('permite crear automáticamente la instalación nueva (PE / PFV / SET) y cargar sus equipos e IPs directamente aunque la base de datos tenga 0 instalaciones previas', async () => {
    const emptyDb = new PSPnetDatabase(`test-p8-direct-new-${Date.now()}`);
    await initializeDatabase(emptyDb);
    expect(await emptyDb.installations.count()).toBe(0);

    const encoder = new TextEncoder();
    const page1Xml = `<?xml version="1.0" encoding="utf-8"?>
      <PageContents>
        <Shapes>
          <Shape ID="1" NameU="Title"><Cell N="PinX" V="5.0"/><Cell N="PinY" V="0.5"/><Text>PE Saso Plano</Text></Shape>
          <Shape ID="2" NameU="Cab"><Cell N="PinX" V="3.0"/><Cell N="PinY" V="4.0"/><Text>ARMARIO CONTROL</Text></Shape>
          <Shape ID="3" NameU="Router"><Cell N="PinX" V="3.1"/><Cell N="PinY" V="3.8"/><Text>Router 2911
10.205.33.1</Text></Shape>
          <Shape ID="4" NameU="Switch"><Cell N="PinX" V="3.4"/><Cell N="PinY" V="3.2"/><Text>Switch 2960
10.205.33.8
10.223.78.100</Text></Shape>
        </Shapes>
      </PageContents>`;

    const vsdxBytes = buildLocalZipArchiveBytes([
      { path: 'visio/pages/page1.xml', data: encoder.encode(page1Xml) },
    ]);

    const draft = await parseExternalDocumentToDraft({
      fileName: 'Saso_Plano.vsdx',
      bytes: vsdxBytes,
    });

    const res = await importDraftDirectlyToInstallation({
      draft,
      installationId: CREATE_NEW_INSTALLATION_TARGET,
      database: emptyDb,
    });

    expect(res.installationCreated).toBe(true);
    expect(res.installationName).toBe('PE Saso Plano');
    expect(res.cabinetsCreated).toBe(1);
    expect(res.devicesCreated).toBe(2);
    expect(res.ipsCreated).toBe(3);

    const instsInDb = await emptyDb.installations.toArray();
    expect(instsInDb).toHaveLength(1);
    expect(instsInDb[0].name).toBe('PE Saso Plano');
    const diagsInDb = await emptyDb.diagrams.toArray();
    expect(diagsInDb).toHaveLength(1);
  });

  it('v0.8.5: recupera máscaras sin puntos de Excel español (255255255240 -> /28), detecta cuadrados discontinuos con nombre rojo como armarios, crea aeros con tecnólogo/SET asociada y valida sugerencias en Esquemas', async () => {
    expect(recoverExcelDotStrippedIpv4('255255255240')).toBe('255.255.255.240');
    expect(recoverExcelDotStrippedIpv4(255255255240)).toBe('255.255.255.240');
    expect(parsePrefixOrMask('255255255240')).toBe(28);
    expect(parsePrefixOrMask(255255255240)).toBe(28);

    const encoder = new TextEncoder();
    const pageXml = `<?xml version="1.0" encoding="utf-8"?>
      <PageContents>
        <Shapes>
          <Shape ID="1" NameU="DashedBox">
            <Cell N="PinX" V="5.0"/><Cell N="PinY" V="4.0"/>
            <Cell N="Width" V="4.0"/><Cell N="Height" V="3.0"/>
            <Cell N="LinePattern" V="7"/>
          </Shape>
          <Shape ID="2" NameU="RedLabel">
            <Cell N="PinX" V="5.0"/><Cell N="PinY" V="5.1"/>
            <Cell N="Width" V="1.8"/><Cell N="Height" V="0.3"/>
            <Section N="Character"><Row><Cell N="Color" V="#ff0000"/></Row></Section>
            <Text>RACK COMUNICACIONES</Text>
          </Shape>
          <Shape ID="3" NameU="InsideDev">
            <Cell N="PinX" V="4.8"/><Cell N="PinY" V="3.8"/>
            <Cell N="Width" V="0.6"/><Cell N="Height" V="0.6"/>
            <Text>Hyper-V
10.205.33.14</Text>
          </Shape>
          <Shape ID="4" NameU="ChildVm">
            <Cell N="PinX" V="5.2"/><Cell N="PinY" V="3.6"/>
            <Cell N="Width" V="0.6"/><Cell N="Height" V="0.6"/>
            <Text>Core
10.205.33.3</Text>
          </Shape>
        </Shapes>
      </PageContents>`;

    const vsdxBytes = buildLocalZipArchiveBytes([
      { path: 'visio/pages/page1.xml', data: encoder.encode(pageXml) },
    ]);

    const draft = await parseExternalDocumentToDraft({
      fileName: 'PE_Saso_Plano.vsdx',
      bytes: vsdxBytes,
    });

    expect(draft.cabinets.map((c) => c.name)).toContain('RACK COMUNICACIONES');
    const hyperDev = draft.devices.find((d) => d.name === 'Hyper-V');
    const coreDev = draft.devices.find((d) => d.name === 'Core');
    expect(hyperDev?.cabinetName).toBe('RACK COMUNICACIONES');
    expect(coreDev?.cabinetName).toBe('RACK COMUNICACIONES');

    // Unificar Core dentro de Hyper-V, configurar 4 aeros Gamesa + SET Asociada + enlace ETH 1 <-> ETH 8
    coreDev!.unifyIntoDeviceId = hyperDev!.id;
    draft.installationName = 'PE Saso Plano';
    draft.installationKind = 'wind';
    draft.detectedTurbineCount = 4;
    draft.detectedTechnologist = 'Gamesa';
    draft.evacuationSubstationName = 'SET Saso Plano';
    draft.avifaunaAutoList = 'ALL';
    draft.avifaunaAutoTechnologist = 'DTBird';
    draft.links.push({
      id: 'lnk-1',
      selected: true,
      sourceDeviceName: 'Hyper-V',
      sourcePortLabel: 'ETH 1',
      targetDeviceName: 'Core',
      targetPortLabel: 'ETH 2',
      mediumType: 'ethernet',
      sourceSection: 'Manual',
    });

    const db85 = new PSPnetDatabase(`test-v085-${Date.now()}`);
    await initializeDatabase(db85);

    const res = await importDraftDirectlyToInstallation({
      draft,
      installationId: CREATE_NEW_INSTALLATION_TARGET,
      createDetectedLinks: true,
      database: db85,
    });

    expect(res.installationCreated).toBe(true);
    const createdInst = await db85.installations.get(res.installationId);
    expect(createdInst?.evacuationSubstationName).toBe('SET Saso Plano');
    expect(createdInst?.avifaunaConfig?.enabled).toBe(true);

    const turbines = await db85.windTurbines
      .where('installationId')
      .equals(res.installationId)
      .toArray();
    expect(turbines).toHaveLength(4);
    expect(turbines[0].technologist).toBe('Gamesa');

    const devsInDb = await db85.devices
      .where('installationId')
      .equals(res.installationId)
      .toArray();
    const coreInDb = devsInDb.find((d) => d.name === 'Core');
    const hyperInDb = devsInDb.find((d) => d.name === 'Hyper-V');
    expect(coreInDb?.parentDeviceId).toBe(hyperInDb?.id);

    // Probar validación masiva de sugerencias en Esquemas
    const connRepo = new ConnectionRepository(db85);
    await db85.connections.add({
      id: 'sug-1',
      installationId: res.installationId,
      sourceDeviceId: hyperInDb!.id,
      targetDeviceId: coreInDb!.id,
      mediumType: 'ethernet',
      validationState: 'suggested',
      notes: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const confirmedCnt = await connRepo.confirmAllSuggestedConnections(
      res.installationId
    );
    expect(confirmedCnt).toBe(1);
    const afterSug = await db85.connections.get('sug-1');
    expect(afterSug?.validationState).toBe('confirmed');
  });

  it('v0.8.7: detecta NAT + Dispositivo NAT y avisos de bocas ETH en Plantilla de Red, y guarda sourceIpId / associatedVlanId en enlaces Multi-VLAN', async () => {
    const db87 = new PSPnetDatabase(`test-v087-${Date.now()}`);
    await initializeDatabase(db87);

    const plan = await buildNetworkSmartDiffPlan({
      rows: [
        {
          'Dispositivo*': 'Firewall',
          'Tipo*': 'Firewall',
          Armario: 'ARMARIO TELECO',
          'IP CORP': '10.205.33.7',
          Mask: '255.255.255.240',
        },
        {
          'Dispositivo*': 'Hyper-V',
          'Tipo*': 'Servidor físico',
          Armario: 'ARMARIO TELECO',
          'IP CORP': '10.205.33.14',
          Mask: '255.255.255.240',
          'IP Local': '10.223.78.1',
          'Mask Local': '255.255.255.0',
          'Boca ETH': '1',
          'Conectado a': 'Firewall',
          'Boca ETH Destino': '4',
          'NAT (SI/NO)': 'SI',
          'Dispositivo NAT': 'Firewall',
        },
      ],
      newInstallationName: 'PE Prueba NAT v087',
      database: db87,
    });

    expect(plan.entries).toHaveLength(2);
    const hyperEntry = plan.entries.find((e) => e.title === 'Hyper-V');
    expect(hyperEntry?.detail).toContain('NAT vía Firewall');
    expect(hyperEntry?.detail).toContain('ETH 1 ↔ Firewall (ETH 4)');

    const applied = await applyNetworkSmartDiffPlan({
      plan,
      applyDeletions: false,
      newInstallationType: 'wind',
      database: db87,
    });

    const devs = await db87.devices
      .where('installationId')
      .equals(applied.installationId)
      .toArray();
    const fw = devs.find((d) => d.name === 'Firewall')!;
    const hv = devs.find((d) => d.name === 'Hyper-V')!;
    expect(hv.natFirewallDeviceId).toBe(fw.id);

    const hvIps = await db87.ipAddresses
      .where('deviceId')
      .equals(hv.id)
      .toArray();
    const corpIp = hvIps.find((i) => i.address === '10.205.33.14')!;

    const connRepo = new ConnectionRepository(db87);
    const vlanConn = await connRepo.create({
      installationId: applied.installationId,
      sourceDeviceId: hv.id,
      sourcePortLabel: 'ETH 2',
      sourceIpId: corpIp.id,
      targetDeviceId: fw.id,
      targetPortLabel: 'ETH 5',
      associatedVlanId: 205,
      mediumType: 'ethernet',
      validationState: 'confirmed',
    });

    expect(vlanConn.sourceIpId).toBe(corpIp.id);
    expect(vlanConn.associatedVlanId).toBe(205);
  });

  it('v0.8.10: «Actualizar versión de Plantillas» detecta si un Excel oficial ya está actualizado (sin aplicar cambios) y respeta las columnas propias de Instalaciones SET', async () => {
    const db810 = new PSPnetDatabase(`test-v0810-${Date.now()}`);
    await initializeDatabase(db810);

    // 1. Construir una plantilla SET oficial completa ya actualizada (con sus 6 columnas, _Catalogos y Leyenda >= 9 filas)
    const wbSetUpToDate = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wbSetUpToDate,
      XLSX.utils.aoa_to_sheet([
        ['Nombre*', 'Siglas', 'Nominal Mw', 'Ubicación', 'Cabecera*', 'Observaciones'],
        ['SET Promotores', 'SPRO', '150', 'Zaragoza', 'SI', ''],
      ]),
      'Instalaciones_SET'
    );
    XLSX.utils.book_append_sheet(
      wbSetUpToDate,
      XLSX.utils.aoa_to_sheet([['SI'], ['NO']]),
      '_Catalogos'
    );
    XLSX.utils.book_append_sheet(
      wbSetUpToDate,
      XLSX.utils.aoa_to_sheet(
        Array.from({ length: 12 }, (_, idx) => [`Fila leyenda ${idx + 1}`, 'Detalle'])
      ),
      'Leyenda_y_Manual'
    );
    const upToDateBytes = XLSX.write(wbSetUpToDate, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const resSame = await upgradeLegacyTemplateWorkbookAndLegend(
      upToDateBytes,
      'Plantilla_Instalaciones_SET_Vacia.xlsx',
      db810
    );
    expect(resSame.status).toBe('already_up_to_date');
    expect(resSame.templateLabel).toContain('SET');
    expect(resSame.outFileName).toBeUndefined();

    // 2. Construir una plantilla Eólica antigua (sin columna «SET Asociada») -> debe detectar que le falta y actualizarla
    const wbOldWind = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wbOldWind,
      XLSX.utils.aoa_to_sheet([
        ['Nombre*', 'Siglas', 'Nominal Mw', 'Liberada Mw', 'Ubicación', 'Nº Aeros*', 'Tecnólogo*'],
        ['PE Saso Plano', 'ESP', '50', '48.5', 'Zaragoza', '16', 'Gamesa'],
      ]),
      'Instalaciones_Eolica'
    );
    const oldWindBytes = XLSX.write(wbOldWind, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    // Mock URL.createObjectURL / revokeObjectURL en entorno Node de test si no existe
    const origCreate = globalThis.URL.createObjectURL;
    const origRevoke = globalThis.URL.revokeObjectURL;
    if (!origCreate) {
      globalThis.URL.createObjectURL = () => 'blob:mock';
      globalThis.URL.revokeObjectURL = () => {};
    }
    try {
      const resUpgraded = await upgradeLegacyTemplateWorkbookAndLegend(
        oldWindBytes,
        'Plantilla_Eolica_Antigua.xlsx',
        db810
      );
      expect(resUpgraded.status).toBe('upgraded');
      expect(resUpgraded.outFileName).toBe('Plantilla_Eolica_Antigua_Actualizada.xlsx');
    } finally {
      if (!origCreate) {
        globalThis.URL.createObjectURL = origCreate;
        globalThis.URL.revokeObjectURL = origRevoke;
      }
    }
  });

  it('v0.9.0: soporta roles Lonwork / Servidor Embebido / Switch Embebido, USB (U60), logos Loytec/Echelon e Interconexión independiente entre 2+ instalaciones con vigilancia de IPs compartidas', async () => {
    expect(DEVICE_ROLE_LABELS.lonwork).toBe('Lonwork');
    expect(DEVICE_ROLE_LABELS.embedded_server).toBe('Servidor Embebido');
    expect(DEVICE_ROLE_LABELS.embedded_switch).toBe('Switch Embebido');
    expect(CABLE_PORT_TYPES).toContain('usb');
    expect(REALISTIC_ICON_KEYS).toContain('real_lon_u60');
    expect(REALISTIC_ICON_KEYS).toContain('real_lon_smartserver');
    expect(TECH_LOGO_ICON_KEYS).toContain('tlogo_loytec_official');
    expect(TECH_LOGO_ICON_KEYS).toContain('tlogo_echelon_official');

    const db90 = new PSPnetDatabase(`test-v090-${Date.now()}`);
    await initializeDatabase(db90);

    const instRepo = new InstallationRepository(db90);
    const connRepo = new ConnectionRepository(db90);
    const diagRepo = new DiagramRepository(db90);
    const ipRepo = new IpAddressRepository(db90);

    const p1 = await instRepo.create({ name: 'PE Norte', type: 'wind' });
    const p2 = await instRepo.create({ name: 'PE Sur', type: 'wind' });
    const p3 = await instRepo.create({ name: 'SET Colectora', type: 'substation' });

    const now = new Date().toISOString();
    await db90.devices.bulkAdd([
      {
        id: 'sw-p1',
        installationId: p1.installation.id,
        name: 'Switch Norte',
        role: 'switch',
        vendor: 'Cisco',
        isHidden: false,
        isVirtual: false,
        customFields: {},
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'lon-p2',
        installationId: p2.installation.id,
        name: 'SmartServer Sur',
        role: 'lonwork',
        vendor: 'Echelon',
        isHidden: false,
        isVirtual: false,
        customFields: {},
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'emb-p3',
        installationId: p3.installation.id,
        name: 'Switch Embebido SET',
        role: 'embedded_switch',
        vendor: 'Loytec',
        isHidden: false,
        isVirtual: false,
        customFields: {},
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // Crear 2 enlaces de interconexión (PE Norte <-> PE Sur <-> SET Colectora)
    const link12 = await connRepo.create({
      installationId: p1.installation.id,
      targetInstallationId: p2.installation.id,
      sourceDeviceId: 'sw-p1',
      sourcePortLabel: 'FO 1',
      targetDeviceId: 'lon-p2',
      targetPortLabel: 'FO 1',
      mediumType: 'fiber',
      isInterPlantLink: true,
    });
    expect(link12.isInterPlantLink).toBe(true);
    expect(link12.label).toBe('enlace');

    const updatedLink12 = await connRepo.update(link12.id, {
      label: 'enlace fibra',
    });
    expect(updatedLink12.label).toBe('enlace fibra');
    expect(updatedLink12.targetInstallationId).toBe(p2.installation.id);

    const settingsRepo = new SettingsRepository(db90);
    const updSettings = await settingsRepo.updatePreferences({
      interPlantLinkDefaultColorHex: '#db2777',
      interPlantLinkDefaultDashStyle: 'dashed',
      interPlantLinkDefaultLabel: 'interconexion',
    });
    expect(updSettings.interPlantLinkDefaultColorHex).toBe('#db2777');
    expect(updSettings.interPlantLinkDefaultDashStyle).toBe('dashed');
    expect(updSettings.interPlantLinkDefaultLabel).toBe('interconexion');

    await connRepo.create({
      installationId: p2.installation.id,
      targetInstallationId: p3.installation.id,
      sourceDeviceId: 'lon-p2',
      targetDeviceId: 'emb-p3',
      mediumType: 'fiber',
      isInterPlantLink: true,
    });

    const clusterIds = await connRepo.getInterconnectedClusterInstallationIds(
      p1.installation.id
    );
    expect(clusterIds).toHaveLength(3);
    expect(clusterIds).toContain(p2.installation.id);
    expect(clusterIds).toContain(p3.installation.id);

    // Verificar independencia total entre esquema individual y esquema interconectado conjunto
    const indP1Before = await diagRepo.getOrCreatePrimaryDiagram(
      p1.installation.id
    );
    await diagRepo.updateNodePositions(indP1Before.id, [
      { entityId: 'sw-p1', entityKind: 'device', x: 111, y: 222 },
    ]);

    const sharedDiag = await diagRepo.getOrCreateSharedDiagram([
      p1.installation.id,
      p2.installation.id,
    ]);
    expect(sharedDiag.isSharedDiagram).toBe(true);
    await diagRepo.updateNodePositions(sharedDiag.id, [
      { entityId: 'sw-p1', entityKind: 'device', x: 888, y: 999 },
    ]);
    await diagRepo.renamePlantFrameInDiagram(
      sharedDiag.id,
      p1.installation.id,
      'Marco Personalizado PE Norte'
    );

    const indP1After = await diagRepo.getOrCreatePrimaryDiagram(
      p1.installation.id
    );
    expect(indP1After.nodeLayouts['sw-p1'].x).toBe(111);
    expect(indP1After.nodeLayouts['sw-p1'].y).toBe(222);

    const sharedAfter = await diagRepo.getOrCreateSharedDiagram([
      p1.installation.id,
      p2.installation.id,
    ]);
    expect(sharedAfter.nodeLayouts['sw-p1'].x).toBe(888);
    expect(sharedAfter.plantFrameLabels?.[p1.installation.id]).toBe(
      'Marco Personalizado PE Norte'
    );

    // Verificar vigilancia NO bloqueante de IP duplicada entre plantas interconectadas (permite guardarla y avisa con warning)
    await ipRepo.create({
      deviceId: 'sw-p1',
      address: '10.223.78.50',
      prefixOrMask: 24,
      category: 'local',
    });
    await ipRepo.create({
      deviceId: 'lon-p2',
      address: '10.223.78.50',
      prefixOrMask: 24,
      category: 'local',
    });
    const detailedP2 = await ipRepo.listDetailedByDevice('lon-p2');
    expect(detailedP2).toHaveLength(1);
    expect(
      detailedP2[0].issues.some(
        (iss) =>
          iss.severity === 'warning' &&
          iss.message.includes('instalación interconectada')
      )
    ).toBe(true);
  });

  it('v0.9.3: prioriza color 10.205.x.x / 10.61.x.x en dispositivos con 2+ VLANs, crea instalación nueva con parámetros completos desde Plantilla y mantiene contención estricta sin solapamiento en esquemas interconectados sin afectar a los individuales', async () => {
    // 1. Prioridad de subred 10.205.x.x y 10.61.x.x por defecto
    const orderedIps = sortByCorporateTechnicalIpv4Priority(
      ['172.16.0.1/24', '10.61.12.5/24', '10.205.33.28/24'],
      (x) => x
    );
    expect(orderedIps[0]).toBe('10.205.33.28/24');
    expect(orderedIps[1]).toBe('10.61.12.5/24');
    expect(orderedIps[2]).toBe('172.16.0.1/24');

    const db93 = new PSPnetDatabase(`test-v093-${Date.now()}`);
    await initializeDatabase(db93);

    // 2. Carga de plantilla creando instalación nueva con todos sus parámetros técnicos (MW, código, aeros, tecnólogo)
    const netPlan = await buildNetworkSmartDiffPlan({
      rows: [
        {
          'Dispositivo*': 'Switch',
          'Tipo*': 'Switch',
          Armario: 'Armario Isotrol',
          'IP Local': '172.16.0.1',
          'Mask Local': '255.255.255.0',
          'IP CORP': '10.205.33.28',
          Mask: '255.255.255.0',
        },
      ],
      newInstallationName: 'PE Inter Nueva 1',
      database: db93,
    });

    const applied = await applyNetworkSmartDiffPlan({
      plan: netPlan,
      applyDeletions: false,
      newInstallationType: 'wind',
      newInstallationParams: {
        name: 'PE Inter Nueva 1',
        code: 'PIN1',
        type: 'wind',
        location: 'Zaragoza',
        status: 'in_preparation',
        nominalPowerMw: 36,
        releasedPowerMw: 34.5,
        turbineCount: 5,
        turbineTechnologists: ['Gamesa'],
      },
      database: db93,
    });

    const createdInst = await db93.installations.get(applied.installationId);
    expect(createdInst?.code).toBe('PIN1');
    expect(createdInst?.nominalPowerMw).toBe(36);
    const autoTurbines = await db93.windTurbines
      .where('installationId')
      .equals(applied.installationId)
      .toArray();
    expect(autoTurbines).toHaveLength(5);

    const devRepo = new DeviceRepository(db93);
    const listedDevs = await devRepo.search({
      installationId: applied.installationId,
    });
    expect(listedDevs).toHaveLength(1);
    // El primer badge IP debe ser el 10.205.33.28 (verde #22c55e) y no 172.16.0.1
    expect(listedDevs[0].ipBadges[0].address).toBe('10.205.33.28');

    // 3. Contención estricta dentro del marco `plant::` y no afectación al esquema individual
    const instRepo = new InstallationRepository(db93);
    const p2 = await instRepo.create({ name: 'PE Inter Nueva 2', type: 'wind' });
    const now = new Date().toISOString();
    await db93.devices.add({
      id: 'sw-inter-2',
      installationId: p2.installation.id,
      name: 'Switch Planta 2',
      role: 'switch',
      vendor: 'Cisco',
      isHidden: false,
      isVirtual: false,
      customFields: {},
      notes: '',
      createdAt: now,
      updatedAt: now,
    });

    const diagRepo = new DiagramRepository(db93);
    const ind1 = await diagRepo.getOrCreatePrimaryDiagram(applied.installationId);
    const sw1Id = listedDevs[0].device.id;
    await diagRepo.updateNodePositions(ind1.id, [
      { entityId: sw1Id, entityKind: 'device', x: 140, y: 210 },
    ]);

    const shared = await diagRepo.getOrCreateSharedDiagram([
      applied.installationId,
      p2.installation.id,
    ]);
    // Mover el dispositivo mucho más a la derecha en el esquema compartido: su marco `plant::` debe expandirse para contenerlo y empujar el marco de la Planta 2 sin solaparse
    const afterDragShared = await diagRepo.updateNodePositions(shared.id, [
      { entityId: sw1Id, entityKind: 'device', x: 1150, y: 420 },
    ]);
    const frame1 = afterDragShared.nodeLayouts[`plant::${applied.installationId}`];
    const frame2 = afterDragShared.nodeLayouts[`plant::${p2.installation.id}`];
    const sw1Shared = afterDragShared.nodeLayouts[sw1Id];
    expect(sw1Shared.x).toBeGreaterThanOrEqual(frame1.x);
    expect(sw1Shared.x + 250).toBeLessThanOrEqual(frame1.x + (frame1.width ?? 0));
    expect(frame2.x).toBeGreaterThanOrEqual(frame1.x + (frame1.width ?? 0) + 150);

    // Ejecutar ajuste fino en el esquema compartido y comprobar que el individual sigue intacto en (140, 210)
    await diagRepo.runSnapAlignAdjustment(shared.id, 'with_cabinets', true);
    const ind1Check = await diagRepo.getOrCreatePrimaryDiagram(applied.installationId);
    expect(ind1Check.nodeLayouts[sw1Id].x).toBe(140);
    expect(ind1Check.nodeLayouts[sw1Id].y).toBe(210);
  });

  it('v0.9.5: Auto-ordenar repetido en esquemas interconectados mantiene recuadros compactos sin agrandar ni solapar parques, soporta Ceñir recuadro de instalación y agrupa conflictos de IP compartida', async () => {
    const db95 = new PSPnetDatabase(`test-v095-${Date.now()}`);
    await initializeDatabase(db95);

    const instRepo = new InstallationRepository(db95);
    const diagRepo = new DiagramRepository(db95);
    const ipRepo = new IpAddressRepository(db95);

    const p1 = await instRepo.create({ name: 'PE Inter A', type: 'wind' });
    const p2 = await instRepo.create({ name: 'PE Inter B', type: 'wind' });
    const now = new Date().toISOString();

    await db95.groups.bulkAdd([
      {
        id: 'cab-a1',
        installationId: p1.installation.id,
        name: 'Armario A1',
        type: 'cabinet',
        collapsed: false,
        hidden: false,
        sortOrder: 0,
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'cab-b1',
        installationId: p2.installation.id,
        name: 'Armario B1',
        type: 'cabinet',
        collapsed: false,
        hidden: false,
        sortOrder: 0,
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
    ]);

    await db95.devices.bulkAdd([
      {
        id: 'dev-a1',
        installationId: p1.installation.id,
        groupId: 'cab-a1',
        name: 'Switch A',
        role: 'switch',
        vendor: 'Cisco',
        isHidden: false,
        isVirtual: false,
        customFields: {},
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'dev-b1',
        installationId: p2.installation.id,
        groupId: 'cab-b1',
        name: 'Switch B',
        role: 'switch',
        vendor: 'Cisco',
        isHidden: false,
        isVirtual: false,
        customFields: {},
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const shared0 = await diagRepo.getOrCreateSharedDiagram([
      p1.installation.id,
      p2.installation.id,
    ]);
    const wInitial1 = shared0.nodeLayouts[`plant::${p1.installation.id}`].width!;
    const wInitial2 = shared0.nodeLayouts[`plant::${p2.installation.id}`].width!;

    // Simular un recuadro de planta agrandado manualmente a 1800 px y pulsar «Ceñir recuadro de instalación»
    await diagRepo.updateNodePositions(shared0.id, [
      {
        entityId: `plant::${p1.installation.id}`,
        entityKind: 'plant_frame',
        width: 1800,
        height: 1100,
        manualSize: true,
      },
    ]);
    const compacted = await diagRepo.compactPlantFrameInSharedDiagram(
      shared0.id,
      p1.installation.id,
      'with_cabinets'
    );
    expect(
      compacted.nodeLayouts[`plant::${p1.installation.id}`].width!
    ).toBeLessThan(900);

    // Ejecutar Auto-ordenar 2 veces seguidas: no debe inflar los recuadros ni solapar un parque sobre otro ni separarlos miles de píxeles
    await diagRepo.runAutoLayout(shared0.id, {
      viewMode: 'with_cabinets',
      preserveManualHandles: false,
    });
    const afterSecondAuto = await diagRepo.runAutoLayout(shared0.id, {
      viewMode: 'with_cabinets',
      preserveManualHandles: false,
    });

    const fA = afterSecondAuto.nodeLayouts[`plant::${p1.installation.id}`];
    const fB = afterSecondAuto.nodeLayouts[`plant::${p2.installation.id}`];
    expect(fA.width).toBe(wInitial1);
    expect(fB.width).toBe(wInitial2);

    const [leftF, rightF] = fA.x <= fB.x ? [fA, fB] : [fB, fA];
    const gapBetweenPlants = rightF.x - (leftF.x + (leftF.width ?? 0));
    expect(gapBetweenPlants).toBeGreaterThanOrEqual(110);
    expect(gapBetweenPlants).toBeLessThanOrEqual(260);

    // Verificar agrupación de IPs repetidas para el modal interactivo de Vigilancia de Red Compartida
    await ipRepo.create({
      deviceId: 'dev-a1',
      address: '10.205.33.33',
      prefixOrMask: 24,
      category: 'local',
    });
    await ipRepo.create({
      deviceId: 'dev-b1',
      address: '10.205.33.33',
      prefixOrMask: 24,
      category: 'local',
    });

    const groups = buildSharedIpConflictGroups({
      interconnectedClusterIds: [p1.installation.id, p2.installation.id],
      clusterAllIps: await db95.ipAddresses.toArray(),
      allDevices: await db95.devices.toArray(),
      allGroups: await db95.groups.toArray(),
      allInstallations: await db95.installations.toArray(),
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].ipAddress).toBe('10.205.33.33');
    expect(groups[0].occurrences).toHaveLength(2);
  });

  it('v0.9.6: en Esquemas Simples con equipos alojados (ej. iRMC en Hyper-V) omite puntos de unión interiores (forbiddenSides) usando únicamente puntos exteriores del recuadro', () => {
    // Simular un Servidor Hyper-V en (100, 200) con iRMC alojado a su derecha (lado 'right' prohibido en Hyper-V porque es interior)
    // conectado a un Switch situado a la derecha en (520, 205)
    const nodePositions = new Map([
      [
        'hyper-v',
        {
          x: 100,
          y: 200,
          width: 184,
          height: 104,
          singleSlotPerSide: true,
          forbiddenSides: new Set<PerimeterSide>(['right']),
        },
      ],
      [
        'switch-1',
        {
          x: 520,
          y: 205,
          width: 124,
          height: 104,
          isSwitchBus: true,
        },
      ],
    ]);

    const routed = chooseDistributedHandlesForEdges({
      edges: [
        {
          id: 'e-host',
          sourceId: 'hyper-v',
          targetId: 'switch-1',
          // Incluso si antes tenía guardado un handle manual interior 'perim-out-right-3', debe descartarlo y salir por el exterior ('top', 'bottom' o 'left')
          fixedSourceHandle: 'perim-out-right-3',
        },
      ],
      nodePositions,
    });

    const assignedSrc = routed.get('e-host')!.sourceHandle;
    expect(assignedSrc.includes('-right-')).toBe(false);
    expect(
      assignedSrc.startsWith('perim-out-top-') ||
        assignedSrc.startsWith('perim-out-bottom-') ||
        assignedSrc.startsWith('perim-out-left-')
    ).toBe(true);
  });
});
