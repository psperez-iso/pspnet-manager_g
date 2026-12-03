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
  theme: 'dark' | 'light';
}): Promise<void> {
  const {
    canvasContainerEl,
    installation,
    viewModeLabel,
    visibleDevicesCount,
    visibleLinksCount,
    theme,
  } = params;

  const bgColor = theme === 'dark' ? '#090e13' : '#f8fafc';

  const dataUrl = await toPng(canvasContainerEl, {
    cacheBust: false,
    pixelRatio: 2,
    backgroundColor: bgColor,
    filter: (node) => {
      if (!(node instanceof HTMLElement)) return true;
      // Excluir controles flotantes de zoom y minimapa para que el PDF salga limpio como plano técnico
      if (
        node.classList.contains('react-flow__controls') ||
        node.classList.contains('react-flow__minimap')
      ) {
        return false;
      }
      return true;
    },
  });

  // Crear PDF A4 Horizontal (297 mm x 210 mm) en una ÚNICA página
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

  // Cabecera / Cajetín superior profesional
  pdf.setFillColor(15, 23, 42);
  pdf.roundedRect(margin, margin, availW, headerH, 2, 2, 'F');

  pdf.setTextColor(16, 185, 129);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('PSPnet Manager — Esquema de Red de Comunicaciones', margin + 4, margin + 6.5);

  pdf.setTextColor(241, 245, 249);
  pdf.setFontSize(9.5);
  pdf.text(
    `Instalacion: ${installation.name}${installation.code ? ` (${installation.code})` : ''}  |  Tipo: ${INSTALLATION_TYPE_LABELS[installation.type]}  |  Vista: ${viewModeLabel}`,
    margin + 4,
    margin + 12.5
  );

  const dateStr = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date());

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(148, 163, 184);
  pdf.text(
    `Estado: ${VALIDATION_STATUS_LABELS[installation.status]}  |  Equipos: ${visibleDevicesCount}  |  Enlaces: ${visibleLinksCount}  |  Fecha: ${dateStr}`,
    pageW - margin - 4,
    margin + 6.5,
    { align: 'right' }
  );

  // Medir proporción real de la imagen capturada para centrarla sin deformar y aprovechando toda la página A4
  const imgDims = await new Promise<{ w: number; h: number }>((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.width || 1600, h: img.height || 900 });
    img.onerror = () => resolve({ w: 1600, h: 900 });
    img.src = dataUrl;
  });

  const imgTopY = margin + headerH + 3;
  // Marco del área del esquema
  pdf.setDrawColor(203, 213, 225);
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
  pdf.save(`Esquema_${safeName || 'Red'}_${viewModeLabel.replace(/\s+/g, '_')}.pdf`);
}
