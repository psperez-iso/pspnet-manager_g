import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import {
  INSTALLATION_TYPE_LABELS,
  VALIDATION_STATUS_LABELS,
} from '../../domain/models/catalogs';
import type { Installation } from '../../domain/models/entities';

export async function exportDiagramSinglePageLandscapePdf(params: {
  canvasContainerEl: HTMLElement;
  installation: Installation;
  viewModeLabel: string;
  visibleDevicesCount: number;
  visibleLinksCount: number;
  pdfTheme: 'dark' | 'light';
}): Promise<void> {
  const {
    canvasContainerEl,
    installation,
    viewModeLabel,
    visibleDevicesCount,
    visibleLinksCount,
    pdfTheme,
  } = params;

  const htmlRoot = document.documentElement;
  const wasHtmlDark = htmlRoot.classList.contains('dark');

  // Aplicar temporalmente la clase de tema elegida para el PDF (por defecto Modo Claro profesional limpio, sin fondo negro!)
  if (pdfTheme === 'light' && wasHtmlDark) {
    htmlRoot.classList.remove('dark');
  } else if (pdfTheme === 'dark' && !wasHtmlDark) {
    htmlRoot.classList.add('dark');
  }

  let dataUrl: string;
  try {
    // Breve espera para que las tarjetas Tailwind actualicen colores al tema del PDF
    await new Promise((r) => setTimeout(r, 90));

    const bgColor = pdfTheme === 'light' ? '#ffffff' : '#0b1219';

    dataUrl = await toPng(canvasContainerEl, {
      cacheBust: false,
      pixelRatio: 2,
      backgroundColor: bgColor,
      filter: (node) => {
        if (!(node instanceof HTMLElement)) return true;
        if (
          node.classList.contains('react-flow__controls') ||
          node.classList.contains('react-flow__minimap')
        ) {
          return false;
        }
        return true;
      },
    });
  } finally {
    // Restaurar exactamente el tema visual activo del usuario en la aplicación
    if (wasHtmlDark && !htmlRoot.classList.contains('dark')) {
      htmlRoot.classList.add('dark');
    } else if (!wasHtmlDark && htmlRoot.classList.contains('dark')) {
      htmlRoot.classList.remove('dark');
    }
  }

  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = 297;
  const pageH = 210;
  const margin = 8;
  const headerH = 16;
  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2 - headerH - 3;

  if (pdfTheme === 'light') {
    // Cajetín técnico limpio y profesional sobre fondo claro
    pdf.setFillColor(241, 245, 249);
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.35);
    pdf.roundedRect(margin, margin, availW, headerH, 2, 2, 'FD');

    pdf.setTextColor(5, 150, 105);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.text(
      'PSPnet Manager — Esquema de Red de Comunicaciones',
      margin + 4,
      margin + 6.5
    );

    pdf.setTextColor(15, 23, 42);
    pdf.setFontSize(9.2);
    pdf.text(
      `Instalacion: ${installation.name}${installation.code ? ` (${installation.code})` : ''}  |  Tipo: ${INSTALLATION_TYPE_LABELS[installation.type]}  |  Vista: ${viewModeLabel}`,
      margin + 4,
      margin + 12.5
    );
  } else {
    pdf.setFillColor(15, 23, 42);
    pdf.roundedRect(margin, margin, availW, headerH, 2, 2, 'F');

    pdf.setTextColor(16, 185, 129);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.text(
      'PSPnet Manager — Esquema de Red de Comunicaciones',
      margin + 4,
      margin + 6.5
    );

    pdf.setTextColor(241, 245, 249);
    pdf.setFontSize(9.2);
    pdf.text(
      `Instalacion: ${installation.name}${installation.code ? ` (${installation.code})` : ''}  |  Tipo: ${INSTALLATION_TYPE_LABELS[installation.type]}  |  Vista: ${viewModeLabel}`,
      margin + 4,
      margin + 12.5
    );
  }

  const dateStr = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date());

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text(
    `Estado: ${VALIDATION_STATUS_LABELS[installation.status]}  |  Equipos: ${visibleDevicesCount}  |  Enlaces: ${visibleLinksCount}  |  Fecha: ${dateStr}`,
    pageW - margin - 4,
    margin + 6.5,
    { align: 'right' }
  );

  const imgDims = await new Promise<{ w: number; h: number }>((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.width || 1600, h: img.height || 900 });
    img.onerror = () => resolve({ w: 1600, h: 900 });
    img.src = dataUrl;
  });

  const imgTopY = margin + headerH + 3;
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.3);
  pdf.rect(margin, imgTopY, availW, availH);

  const ratio = Math.min(availW / imgDims.w, availH / imgDims.h);
  const drawW = imgDims.w * ratio;
  const drawH = imgDims.h * ratio;
  const drawX = margin + (availW - drawW) / 2;
  const drawY = imgTopY + (availH - drawH) / 2;

  pdf.addImage(dataUrl, 'PNG', drawX, drawY, drawW, drawH, undefined, 'FAST');

  const safeName = installation.name
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 40);
  pdf.save(
    `Esquema_${safeName || 'Red'}_${viewModeLabel.replace(/\s+/g, '_')}_${pdfTheme === 'light' ? 'Claro' : 'Oscuro'}.pdf`
  );
}
