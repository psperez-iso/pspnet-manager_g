import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import type {
  Device,
  DiagnosticCheckItem,
  DiagnosticSession,
  Installation,
} from '../../domain/models/entities';
import {
  formatDateTimeEs,
  getSpainFileTimestamp,
} from '../../utils/sanitize';
import { triggerBinaryDownload } from '../../utils/localZipArchive';

const CHECK_STATUS_LABELS: Record<DiagnosticCheckItem['status'], string> = {
  pending: 'PENDIENTE',
  ok: 'CORRECTO (OK)',
  failed: 'FALLO DETECTADO',
  not_applicable: 'NO APLICA (N/A)',
};

export async function exportDiagnosticSessionToExcel(params: {
  session: DiagnosticSession;
  installation?: Installation;
  device?: Device;
}): Promise<string> {
  const { session, installation, device } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PSPnet Manager';

  const ws = wb.addWorksheet('Informe_Diagnostico');
  ws.properties.tabColor = { argb: 'FF0284C7' };
  ws.columns = [
    { key: 'order', width: 10 },
    { key: 'title', width: 44 },
    { key: 'status', width: 20 },
    { key: 'rationale', width: 52 },
    { key: 'notes', width: 38 },
  ];

  ws.mergeCells('A1:E1');
  ws.getRow(1).height = 28;
  const c1 = ws.getCell('A1');
  c1.value = 'PSPnet Manager — INFORME DE DIAGNÓSTICO TÉCNICO GUIADO';
  c1.font = { name: 'Calibri', bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  c1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  ws.mergeCells('A2:E2');
  ws.getRow(2).height = 20;
  const c2 = ws.getCell('A2');
  const instName = installation ? installation.name : 'Instalación';
  const devTxt = device ? ` · Dispositivo: ${device.name}` : ' · Nivel Planta General';
  const sessState =
    session.sessionStatus === 'resolved' ? 'RESUELTO' : 'EN CURSO (ABIERTO)';
  c2.value = `Instalación: ${instName}${devTxt}   |   Estado sesión: ${sessState}   |   Actualizado: ${formatDateTimeEs(session.updatedAt)}`;
  c2.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FF065F46' } };
  c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
  c2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  ws.mergeCells('A3:E3');
  ws.getRow(3).height = 22;
  const c3 = ws.getCell('A3');
  c3.value = `Síntoma analizado: ${session.symptom}${session.resolutionSummary ? `   |   Resolución: ${session.resolutionSummary}` : ''}`;
  c3.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FF1E293B' } };
  c3.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  c3.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  const hdr = ws.getRow(4);
  hdr.height = 23;
  [
    'PASO',
    'COMPROBACIÓN TÉCNICA',
    'RESULTADO',
    'FUNDAMENTO / DATO LOCAL',
    'OBSERVACIONES DE CAMPO',
  ].forEach((label, idx) => {
    const cell = hdr.getCell(idx + 1);
    cell.value = label;
    cell.font = { name: 'Calibri', bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  });

  session.checks
    .slice()
    .sort((a, b) => a.order - b.order)
    .forEach((chk, idx) => {
      const r = ws.addRow({
        order: `#${chk.order}`,
        title: chk.title,
        status: CHECK_STATUS_LABELS[chk.status],
        rationale: chk.rationale,
        notes: chk.notes || '—',
      });
      r.height = 28;
      const bg = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
      for (let c = 1; c <= 5; c += 1) {
        const cell = r.getCell(c);
        cell.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF1E293B' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
        cell.border = {
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      }
      const stCell = r.getCell(3);
      if (chk.status === 'ok') {
        stCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
        stCell.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FF166534' } };
      } else if (chk.status === 'failed') {
        stCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
        stCell.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FF991B1B' } };
      } else if (chk.status === 'pending') {
        stCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
        stCell.font = { name: 'Calibri', bold: true, size: 9.5, color: { argb: 'FF92400E' } };
      }
    });

  ws.views = [{ state: 'frozen', ySplit: 4 }];

  const safeSlug = (installation?.name ?? 'Diagnostico')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 32);
  const fileName = `Diagnostico_Guiado_${safeSlug}_${getSpainFileTimestamp(false)}.xlsx`;
  const buf = await wb.xlsx.writeBuffer();
  triggerBinaryDownload(
    new Uint8Array(buf as ArrayBuffer),
    fileName,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  return fileName;
}

export function exportDiagnosticSessionToPdf(params: {
  session: DiagnosticSession;
  installation?: Installation;
  device?: Device;
}): string {
  const { session, installation, device } = params;
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 297;
  const pageH = 210;
  const margin = 10;
  const usableW = pageW - margin * 2;
  let pageNum = 1;

  const instName = installation ? installation.name : 'Instalacion';
  const devTxt = device ? ` | Equipo: ${device.name}` : ' | Nivel Planta';
  const sessState =
    session.sessionStatus === 'resolved' ? 'RESUELTO' : 'ABIERTO';

  const drawHeader = () => {
    pdf.setFillColor(15, 23, 42);
    pdf.roundedRect(margin, margin, usableW, 20, 2, 2, 'F');

    pdf.setTextColor(16, 185, 129);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.text(
      'PSPnet Manager  |  Informe de Diagnostico Tecnico Guiado',
      margin + 4,
      margin + 6.5
    );

    pdf.setTextColor(241, 245, 249);
    pdf.setFontSize(8.5);
    pdf.text(
      `Planta: ${instName}${devTxt}   |   Estado: ${sessState}   |   Fecha (Espana): ${formatDateTimeEs(session.updatedAt)}`,
      margin + 4,
      margin + 12
    );

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.8);
    pdf.setTextColor(203, 213, 225);
    pdf.text(
      `Sintoma: ${session.symptom}`.slice(0, 145),
      margin + 4,
      margin + 17
    );

    pdf.text(`Pag. ${pageNum}`, pageW - margin - 4, margin + 6.5, {
      align: 'right',
    });
  };

  drawHeader();
  let y = margin + 24;

  if (session.resolutionSummary && session.resolutionSummary.trim()) {
    pdf.setFillColor(236, 253, 245);
    pdf.roundedRect(margin, y, usableW, 11, 1.5, 1.5, 'F');
    pdf.setTextColor(6, 95, 70);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.text(
      `Conclusiones / Resolucion registrada: ${session.resolutionSummary.replace(/\s+/g, ' ')}`.slice(
        0,
        155
      ),
      margin + 3,
      y + 7
    );
    y += 14;
  }

  for (const chk of [...session.checks].sort((a, b) => a.order - b.order)) {
    const blockH = chk.notes?.trim() ? 22 : 16;
    if (y + blockH > pageH - margin) {
      pdf.addPage('a4', 'landscape');
      pageNum += 1;
      drawHeader();
      y = margin + 24;
    }

    if (chk.status === 'ok') pdf.setFillColor(240, 253, 244);
    else if (chk.status === 'failed') pdf.setFillColor(254, 242, 242);
    else pdf.setFillColor(248, 250, 252);

    pdf.setDrawColor(203, 213, 225);
    pdf.roundedRect(margin, y, usableW, blockH, 1.5, 1.5, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.2);
    pdf.setTextColor(15, 23, 42);
    pdf.text(
      `#${chk.order} [${CHECK_STATUS_LABELS[chk.status]}]  ${chk.title}`.slice(
        0,
        142
      ),
      margin + 3,
      y + 5.8
    );

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.2);
    pdf.setTextColor(71, 85, 105);
    pdf.text(chk.rationale.slice(0, 165), margin + 3, y + 11.5);

    if (chk.notes?.trim()) {
      pdf.setFont('helvetica', 'bold');
      pdf.setTextColor(3, 105, 161);
      pdf.text(
        `Notas de campo: ${chk.notes.replace(/\s+/g, ' ')}`.slice(0, 160),
        margin + 3,
        y + 17.5
      );
    }

    y += blockH + 2.5;
  }

  const safeSlug = (installation?.name ?? 'Diagnostico')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 32);
  const fileName = `Diagnostico_Guiado_${safeSlug}_${getSpainFileTimestamp(false)}.pdf`;
  pdf.save(fileName);
  return fileName;
}
