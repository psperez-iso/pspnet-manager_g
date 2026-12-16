import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { initializeDatabase, PSPnetDatabase } from '../../src/storage/db';
import { InstallationRepository } from '../../src/storage/repositories/installationRepository';
import { buildLocalZipArchiveBytes } from '../../src/utils/localZipArchive';
import { parsePrefixOrMask, recoverExcelDotStrippedIpv4 } from '../../src/domain/ipv4/ipv4Engine';
import { ConnectionRepository } from '../../src/storage/repositories/connectionRepository';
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
});
