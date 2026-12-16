/**
 * Motor ligero 100 % local (cero llamadas a internet ni CDNs externas) para asistir la extracción
 * óptica de etiquetas y direcciones IPv4 sobre imágenes de esquemas (.jpg, .jpeg, .png, .webp).
 *
 * Renderiza glifos de referencia en un `<canvas>` oculto del propio navegador, segmenta bandas
 * horizontales de texto oscuro sobre fondo claro (planos CAD/Visio exportados a imagen) y
 * reconstruye candidatos de líneas e IPs, acompañados siempre de advertencia explícita de revisión.
 */

const OCR_CHARSET = '0123456789.ABCDEFGHIJKLMNOPQRSTUVWXYZ/-:';
const GLYPH_W = 10;
const GLYPH_H = 14;

interface ReferenceGlyph {
  ch: string;
  mask: Uint8Array;
  inkCount: number;
}

let cachedGlyphs: ReferenceGlyph[] | null = null;

function getReferenceGlyphs(): ReferenceGlyph[] {
  if (cachedGlyphs) return cachedGlyphs;
  if (typeof document === 'undefined') return [];

  const canvas = document.createElement('canvas');
  canvas.width = GLYPH_W;
  canvas.height = GLYPH_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];

  const list: ReferenceGlyph[] = [];
  for (const ch of OCR_CHARSET) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, GLYPH_W, GLYPH_H);
    ctx.fillStyle = '#000000';
    ctx.font = 'bold 12px Arial, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(ch, 1, 1);

    const img = ctx.getImageData(0, 0, GLYPH_W, GLYPH_H).data;
    const mask = new Uint8Array(GLYPH_W * GLYPH_H);
    let ink = 0;
    for (let i = 0; i < GLYPH_W * GLYPH_H; i += 1) {
      const lum =
        0.299 * img[i * 4] + 0.587 * img[i * 4 + 1] + 0.114 * img[i * 4 + 2];
      if (lum < 155) {
        mask[i] = 1;
        ink += 1;
      }
    }
    list.push({ ch, mask, inkCount: Math.max(1, ink) });
  }
  cachedGlyphs = list;
  return list;
}

export async function runLocalCanvasOcrOnImageFile(
  file: File
): Promise<{ recognizedText: string; previewDataUrl: string }> {
  const previewDataUrl = await readFileAsDataUrl(file);
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return { recognizedText: '', previewDataUrl };
  }

  try {
    const imgEl = await loadImageElement(previewDataUrl);
    const scale = Math.min(2, Math.max(1, 1600 / Math.max(1, imgEl.width)));
    const w = Math.min(2400, Math.max(64, Math.round(imgEl.width * scale)));
    const h = Math.min(2000, Math.max(64, Math.round(imgEl.height * scale)));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { recognizedText: '', previewDataUrl };

    ctx.drawImage(imgEl, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;

    // Binarizar píxeles oscuros que no sean líneas largas continuas de cajas/cables
    const bin = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i += 1) {
      const r = rgba[i * 4];
      const g = rgba[i * 4 + 1];
      const b = rgba[i * 4 + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      // Ignorar trazos verdes/naranjas saturados de cables Ethernet en planos Visio
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const saturation = maxC > 0 ? (maxC - minC) / maxC : 0;
      const isRedCabinetTitle = r > 160 && g < 75 && b < 75;
      if ((lum < 145 && saturation < 0.52) || isRedCabinetTitle) {
        bin[i] = 1;
      }
    }

    const refs = getReferenceGlyphs();
    if (refs.length === 0) return { recognizedText: '', previewDataUrl };

    const recognizedLines: string[] = [];
    // Buscar bandas horizontales cortas de texto (altura entre 9 y 28 px)
    const rowInk = new Uint32Array(h);
    for (let y = 0; y < h; y += 1) {
      let s = 0;
      const off = y * w;
      for (let x = 0; x < w; x += 1) s += bin[off + x];
      rowInk[y] = s;
    }

    let y = 4;
    while (y < h - 10) {
      if (rowInk[y] < 4 || rowInk[y] > w * 0.45) {
        y += 1;
        continue;
      }
      const bandTop = y;
      while (y < h - 2 && rowInk[y] >= 3 && rowInk[y] <= w * 0.48 && y - bandTop < 32) {
        y += 1;
      }
      const bandBottom = y;
      const bandH = bandBottom - bandTop;
      if (bandH < 8 || bandH > 30) continue;

      // Segmentar grupos horizontales de caracteres en la banda
      let x = 4;
      while (x < w - 16) {
        let colHasInk = false;
        for (let yy = bandTop; yy < bandBottom; yy += 1) {
          if (bin[yy * w + x]) {
            colHasInk = true;
            break;
          }
        }
        if (!colHasInk) {
          x += 1;
          continue;
        }

        // Agrupar palabra/bloque con huecos menores de 14 px
        const segStart = x;
        let blankRun = 0;
        while (x < w - 2 && blankRun <= 14 && x - segStart < 340) {
          let has = false;
          for (let yy = bandTop; yy < bandBottom; yy += 1) {
            if (bin[yy * w + x]) {
              has = true;
              break;
            }
          }
          if (has) blankRun = 0;
          else blankRun += 1;
          x += 1;
        }
        const segEnd = Math.max(segStart + 1, x - blankRun);
        if (segEnd - segStart < 24) continue;

        const decoded = decodeCharacterRun(
          bin,
          w,
          segStart,
          segEnd,
          bandTop,
          bandBottom,
          refs
        );
        if (
          decoded.length >= 4 &&
          (/(?:\d{1,3}\.){2,3}\d{1,3}/.test(decoded) ||
            /SWITCH|ROUTER|VISOR|ARMARIO|UCS|RTU|PORT|VLAN|SERVER|SERVIDOR|FIREWALL/.test(
              decoded
            ))
        ) {
          recognizedLines.push(decoded);
        }
      }
    }

    return {
      recognizedText: recognizedLines.slice(0, 120).join('\n'),
      previewDataUrl,
    };
  } catch {
    return { recognizedText: '', previewDataUrl };
  }
}

function decodeCharacterRun(
  bin: Uint8Array,
  stride: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  refs: ReferenceGlyph[]
): string {
  let out = '';
  let cx = x0;
  let blankCols = 0;

  while (cx < x1) {
    let has = false;
    for (let yy = y0; yy < y1; yy += 1) {
      if (bin[yy * stride + cx]) {
        has = true;
        break;
      }
    }
    if (!has) {
      blankCols += 1;
      cx += 1;
      continue;
    }
    if (blankCols >= 4 && out.length > 0 && !out.endsWith(' ')) {
      out += ' ';
    }
    blankCols = 0;

    const charStart = cx;
    while (cx < x1 && cx - charStart < 24) {
      let colInk = false;
      for (let yy = y0; yy < y1; yy += 1) {
        if (bin[yy * stride + cx]) {
          colInk = true;
          break;
        }
      }
      if (!colInk) break;
      cx += 1;
    }
    const charEnd = cx;
    const cw = charEnd - charStart;

    // Recortar caja vertical exacta del carácter
    let cy0 = y0;
    let cy1 = y1 - 1;
    while (cy0 < cy1) {
      let rowHas = false;
      for (let xx = charStart; xx < charEnd; xx += 1) {
        if (bin[cy0 * stride + xx]) {
          rowHas = true;
          break;
        }
      }
      if (rowHas) break;
      cy0 += 1;
    }
    while (cy1 > cy0) {
      let rowHas = false;
      for (let xx = charStart; xx < charEnd; xx += 1) {
        if (bin[cy1 * stride + xx]) {
          rowHas = true;
          break;
        }
      }
      if (rowHas) break;
      cy1 -= 1;
    }
    const chH = cy1 - cy0 + 1;

    // Punto decimal de IPv4 (caja pequeña baja)
    if (cw <= 4 && chH <= 5 && cy0 >= y0 + (y1 - y0) * 0.45) {
      out += '.';
      continue;
    }
    if (cw < 2 || chH < 5) continue;

    // Escalar carácter a GLYPH_W x GLYPH_H y buscar mejor correlación
    let bestChar = '';
    let bestScore = -1;
    for (const ref of refs) {
      if (ref.ch === '.') continue;
      let match = 0;
      let union = 0;
      for (let gy = 0; gy < GLYPH_H; gy += 1) {
        const sy = Math.min(cy1, cy0 + Math.floor((gy * chH) / GLYPH_H));
        for (let gx = 0; gx < GLYPH_W; gx += 1) {
          const sx = Math.min(
            charEnd - 1,
            charStart + Math.floor((gx * cw) / GLYPH_W)
          );
          const a = bin[sy * stride + sx];
          const b = ref.mask[gy * GLYPH_W + gx];
          if (a && b) match += 1;
          if (a || b) union += 1;
        }
      }
      const score = union > 0 ? match / union : 0;
      if (score > bestScore) {
        bestScore = score;
        bestChar = ref.ch;
      }
    }
    if (bestScore >= 0.34 && bestChar) {
      out += bestChar;
    }
  }

  return out.trim();
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}
