import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import { getSpainFileTimestamp } from './sanitize';

export interface ReportColumnSpec {
  id: string;
  label: string;
}

export function exportTableToExcelWithContext(params: {
  filePrefix: string;
  sheetName: string;
  title: string;
  contextSubtitle: string;
  columns: ReportColumnSpec[];
  rows: Array<Record<string, string>>;
}): void {
  const { filePrefix, sheetName, title, contextSubtitle, columns, rows } = params;

  const headerBanner = [
    [title],
    [`Ámbito / Filtro aplicado: ${contextSubtitle}`],
    [
      `Fecha extracción (España): ${new Intl.DateTimeFormat('es-ES', {
        timeZone: 'Europe/Madrid',
        dateStyle: 'short',
        timeStyle: 'medium',
      }).format(new Date())}  |  Total registros: ${rows.length}`,
    ],
    [],
    columns.map((c) => c.label),
  ];

  const dataMatrix = rows.map((r) => columns.map((c) => r[c.id] ?? ''));
  const ws = XLSX.utils.aoa_to_sheet([...headerBanner, ...dataMatrix]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, `${filePrefix}_${getSpainFileTimestamp(false)}.xlsx`);
}

export function exportTableToPdfWithContext(params: {
  filePrefix: string;
  title: string;
  contextSubtitle: string;
  columns: ReportColumnSpec[];
  rows: Array<Record<string, string>>;
}): void {
  const { filePrefix, title, contextSubtitle, columns, rows } = params;
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 297;
  const pageH = 210;
  const margin = 10;
  const usableW = pageW - margin * 2;
  const colW = usableW / Math.max(1, columns.length);

  const dateEs = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date());

  const drawHeader = (page: number) => {
    pdf.setFillColor(15, 23, 42);
    pdf.roundedRect(margin, margin, usableW, 18, 2, 2, 'F');
    pdf.setTextColor(16, 185, 129);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.text(title, margin + 4, margin + 6);

    pdf.setTextColor(241, 245, 249);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.2);
    pdf.text(
      `Ambito / Seleccion: ${contextSubtitle}`.slice(0, 125),
      margin + 4,
      margin + 11.2
    );

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.8);
    pdf.setTextColor(203, 213, 225);
    pdf.text(
      `Total registros: ${rows.length}  |  Fecha (Espana): ${dateEs}`,
      margin + 4,
      margin + 15.8
    );

    pdf.setTextColor(148, 163, 184);
    pdf.text(`Pag. ${page}`, pageW - margin - 4, margin + 6, { align: 'right' });

    const thY = margin + 20.5;
    pdf.setFillColor(226, 232, 240);
    pdf.rect(margin, thY, usableW, 7, 'F');
    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.2);
    columns.forEach((c, idx) => {
      pdf.text(c.label.slice(0, 24), margin + idx * colW + 1.5, thY + 4.7);
    });
  };

  let page = 1;
  drawHeader(page);
  let y = margin + 27.5;

  rows.forEach((r, idx) => {
    if (y + 6.8 > pageH - margin) {
      pdf.addPage('a4', 'landscape');
      page += 1;
      drawHeader(page);
      y = margin + 27.5;
    }
    if (idx % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(margin, y, usableW, 6.8, 'F');
    }
    pdf.setDrawColor(226, 232, 240);
    pdf.line(margin, y + 6.8, margin + usableW, y + 6.8);
    pdf.setTextColor(30, 41, 59);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(6.9);
    columns.forEach((c, cIdx) => {
      const val = r[c.id] ?? '';
      const maxCh = Math.max(8, Math.floor(colW / 1.65));
      pdf.text(
        val.length > maxCh ? `${val.slice(0, maxCh - 1)}…` : val,
        margin + cIdx * colW + 1.5,
        y + 4.5
      );
    });
    y += 6.8;
  });

  pdf.save(`${filePrefix}_${getSpainFileTimestamp(false)}.pdf`);
}
