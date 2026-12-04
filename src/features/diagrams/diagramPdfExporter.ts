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

  // Color neutro claro profesional (#e2e8f0, gris pizarra suave, ni blanco puro ni negro) detrás del esquema,
  // SIN cambiar jamás el tema de la aplicación web para que no exista ningún parpadeo en pantalla.
  const canvasBackdropHex = pdfTheme === 'light' ? '#e2e8f0' : '#0b1219';

  const dataUrl = await toPng(canvasContainerEl, {
    cacheBust: false,
    pixelRatio: 2,
    backgroundColor: canvasBackdropHex,
    style: {
      backgroundColor: canvasBackdropHex,
      backgroundImage: 'none',
      borderRadius: '0px',
      border: 'none',
      boxShadow: 'none',
    },
    filter: (node: unknown) => {
      if (!(node instanceof Element)) {
        return true;
      }
      const cls = node.classList;
      if (
        cls.contains('react-flow__controls') ||
        cls.contains('react-flow__minimap')
      ) {
        return false;
      }
      // En modo fondo claro neutro quitamos la rejilla oscura de fondo para que luzca limpio #e2e8f0
      if (pdfTheme === 'light' && cls.contains('react-flow__background')) {
        return false;
      }
      return true;
    },
  });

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

  // Mantener SIEMPRE la cabecera oscura corporativa profesional (sólo cambia el fondo tras el propio esquema)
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
    `Instalacion: ${installation.name}${installation.code ? ` (${installation.code})` : ''}  |  Tipo: ${INSTALLATION_TYPE_LABELS[installation.type]}  |  Modo esquema: ${viewModeLabel}`,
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

  const imgDims = await new Promise<{ w: number; h: number }>((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.width || 1600, h: img.height || 900 });
    img.onerror = () => resolve({ w: 1600, h: 900 });
    img.src = dataUrl;
  });

  const imgTopY = margin + headerH + 3;
  // Rellenar también todo el cajón contenedor del esquema con el mismo color neutro claro (#e2e8f0) o modo oscuro (#0b1219)
  if (pdfTheme === 'light') {
    pdf.setFillColor(226, 232, 240);
  } else {
    pdf.setFillColor(11, 18, 25);
  }
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.35);
  pdf.rect(margin, imgTopY, availW, availH, 'FD');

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
