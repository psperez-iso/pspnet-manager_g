/**
 * Lectores binarios 100 % locales (cero llamadas de red ni servidores externos)
 * para descomprimir archivos Visio modernos (.vsdx / PKZIP), flujos PDF (/FlateDecode)
 * y archivos Visio clásicos binarios (.vsd / OLE2 Compound File + LZSS).
 */

async function decompressRawBytes(
  compressed: Uint8Array,
  format: 'deflate-raw' | 'deflate'
): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') {
    return null;
  }
  try {
    const ds = new DecompressionStream(format);
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const blob = new Blob([copy.buffer]);
    const decompressedStream = blob.stream().pipeThrough(ds);
    const ab = await new Response(decompressedStream).arrayBuffer();
    return new Uint8Array(ab);
  } catch {
    return null;
  }
}

/**
 * Descomprime un flujo zlib/deflate de un objeto PDF (/FlateDecode).
 */
export async function inflateZlibStreamLocal(
  compressed: Uint8Array
): Promise<Uint8Array | null> {
  const trimmed = trimTrailingPdfStreamNewlines(compressed);
  const resZlib = await decompressRawBytes(trimmed, 'deflate');
  if (resZlib && resZlib.length > 0) return resZlib;

  const resRaw = await decompressRawBytes(trimmed, 'deflate-raw');
  if (resRaw && resRaw.length > 0) return resRaw;

  if (trimmed.length > 2) {
    const strippedHeader = trimmed.subarray(2);
    const resStripped = await decompressRawBytes(strippedHeader, 'deflate-raw');
    if (resStripped && resStripped.length > 0) return resStripped;
  }
  return null;
}

function trimTrailingPdfStreamNewlines(data: Uint8Array): Uint8Array {
  let end = data.length;
  while (end > 0 && (data[end - 1] === 0x0a || data[end - 1] === 0x0d)) {
    end -= 1;
  }
  return end === data.length ? data : data.subarray(0, end);
}

/**
 * Extrae entradas de un archivo ZIP local (como un `.vsdx` de Microsoft Visio)
 * recorriendo el Directorio Central PKZIP para soportar descriptores de datos (bit 3).
 */
export async function extractZipEntriesLocal(
  zipBytes: Uint8Array
): Promise<Map<string, Uint8Array>> {
  const entries = new Map<string, Uint8Array>();
  if (zipBytes.length < 22) return entries;

  const dv = new DataView(
    zipBytes.buffer,
    zipBytes.byteOffset,
    zipBytes.byteLength
  );

  // Buscar firma End of Central Directory (0x06054b50) desde el final
  let eocdOffset = -1;
  const minSearch = Math.max(0, zipBytes.length - 65558);
  for (let i = zipBytes.length - 22; i >= minSearch; i -= 1) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  const decoder = new TextDecoder('utf-8');

  if (eocdOffset !== -1) {
    const totalEntries = dv.getUint16(eocdOffset + 10, true);
    const centralDirOffset = dv.getUint32(eocdOffset + 16, true);
    let ptr = centralDirOffset;

    for (let idx = 0; idx < totalEntries; idx += 1) {
      if (ptr + 46 > zipBytes.length) break;
      const sig = dv.getUint32(ptr, true);
      if (sig !== 0x02014b50) break;

      const method = dv.getUint16(ptr + 10, true);
      const compSize = dv.getUint32(ptr + 20, true);
      const nameLen = dv.getUint16(ptr + 28, true);
      const extraLen = dv.getUint16(ptr + 30, true);
      const commentLen = dv.getUint16(ptr + 32, true);
      const localHdrOffset = dv.getUint32(ptr + 42, true);

      const fileName = decoder.decode(
        zipBytes.subarray(ptr + 46, ptr + 46 + nameLen)
      );
      ptr += 46 + nameLen + extraLen + commentLen;

      if (fileName.endsWith('/') || localHdrOffset + 30 > zipBytes.length) {
        continue;
      }
      if (dv.getUint32(localHdrOffset, true) !== 0x04034b50) {
        continue;
      }
      const localNameLen = dv.getUint16(localHdrOffset + 26, true);
      const localExtraLen = dv.getUint16(localHdrOffset + 28, true);
      const dataStart = localHdrOffset + 30 + localNameLen + localExtraLen;
      if (dataStart + compSize > zipBytes.length) continue;

      const rawSlice = zipBytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) {
        entries.set(fileName, rawSlice);
      } else if (method === 8) {
        const inflated = await decompressRawBytes(rawSlice, 'deflate-raw');
        if (inflated) {
          entries.set(fileName, inflated);
        }
      }
    }
  }

  return entries;
}

/**
 * Descompresor LZSS de ventana deslizante de 4096 bytes (`wpos = 0x0FEE`) usado
 * internamente por Microsoft Visio (.vsd versiones 6 a 11 / Visio 2000-2010).
 */
export function decompressVisioLzssStream(comp: Uint8Array): Uint8Array {
  const windowBuf = new Uint8Array(4096);
  let wpos = 0x0fee;
  const out: number[] = [];
  let i = 0;
  const n = comp.length;

  while (i < n) {
    const flags = comp[i];
    i += 1;
    for (let bit = 0; bit < 8; bit += 1) {
      if (i >= n) break;
      if ((flags & (1 << bit)) !== 0) {
        const b = comp[i];
        i += 1;
        out.push(b);
        windowBuf[wpos] = b;
        wpos = (wpos + 1) & 0x0fff;
      } else {
        if (i + 1 >= n) {
          i = n;
          break;
        }
        const b1 = comp[i];
        const b2 = comp[i + 1];
        i += 2;
        const offset = b1 | ((b2 & 0xf0) << 4);
        const length = (b2 & 0x0f) + 3;
        for (let k = 0; k < length; k += 1) {
          const b = windowBuf[(offset + k) & 0x0fff];
          out.push(b);
          windowBuf[wpos] = b;
          wpos = (wpos + 1) & 0x0fff;
        }
      }
    }
  }

  return new Uint8Array(out);
}

function collectReadableStringsFromBuffer(
  data: Uint8Array,
  orderedOut: string[],
  seen: Set<string>
): void {
  // 1. Cadenas UTF-16LE (estándar interno de formas y celdas en Visio 2003-2010)
  let u16Chars: number[] = [];
  const flushU16 = () => {
    if (u16Chars.length >= 3) {
      const raw = String.fromCharCode(...u16Chars)
        .replace(/[\u0000-\u001f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (raw.length >= 2 && !seen.has(raw)) {
        seen.add(raw);
        orderedOut.push(raw);
      }
    }
    u16Chars = [];
  };

  for (let i = 0; i + 1 < data.length; i += 2) {
    const lo = data[i];
    const hi = data[i + 1];
    const isPrintableLatin =
      hi === 0x00 &&
      ((lo >= 0x20 && lo <= 0x7e) ||
        (lo >= 0xc0 && lo <= 0xff) ||
        lo === 0x0a ||
        lo === 0x0d ||
        lo === 0xba ||
        lo === 0xaa);
    const isLineSep = hi === 0x20 && lo === 0x28;
    if (isPrintableLatin) {
      u16Chars.push(lo);
    } else if (isLineSep) {
      u16Chars.push(0x0a);
    } else {
      flushU16();
    }
  }
  flushU16();

  // 2. Cadenas ASCII / Latin-1 con direcciones IPv4 o términos de red
  let ascChars: number[] = [];
  const flushAsc = () => {
    if (ascChars.length >= 4) {
      const raw = String.fromCharCode(...ascChars)
        .replace(/\s+/g, ' ')
        .trim();
      if (
        /\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(raw) &&
        !seen.has(raw)
      ) {
        seen.add(raw);
        orderedOut.push(raw);
      }
    }
    ascChars = [];
  };

  for (let i = 0; i < data.length; i += 1) {
    const b = data[i];
    if ((b >= 0x20 && b <= 0x7e) || b === 0x0a || b === 0x0d) {
      ascChars.push(b);
    } else {
      flushAsc();
    }
  }
  flushAsc();
}

/**
 * Lee un documento binario Microsoft Visio `.vsd` (OLE2 Compound File),
 * extrae el flujo `VisioDocument`, descomprime recursivamente sus bloques LZSS
 * y devuelve en orden las cadenas de texto legibles de formas y tablas embebidas.
 */
export function extractVisioVsdStringsLocal(bytes: Uint8Array): string[] {
  const orderedOut: string[] = [];
  const seen = new Set<string>();

  if (bytes.length < 512) return orderedOut;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Verificar cabecera OLE2 (0xD0CF11E0A1B11AE1)
  const isOle2 =
    dv.getUint32(0, true) === 0xe011cfd0 &&
    dv.getUint32(4, true) === 0xe11ab1a1;

  if (!isOle2) {
    collectReadableStringsFromBuffer(bytes, orderedOut, seen);
    return orderedOut;
  }

  const sectorShift = dv.getUint16(30, true);
  const sectorSize = 1 << sectorShift;
  if (sectorSize < 512 || sectorSize > 4096) {
    collectReadableStringsFromBuffer(bytes, orderedOut, seen);
    return orderedOut;
  }

  const firstDirSector = dv.getUint32(48, true);
  const difat: number[] = [];
  for (let i = 0; i < 109; i += 1) {
    const sec = dv.getUint32(76 + i * 4, true);
    if (sec < 0xfffffffc) difat.push(sec);
  }

  // Soporte DIFAT extendido para ficheros .vsd grandes (> 7 MB)
  let nextDifatSec = dv.getUint32(68, true);
  const numDifatSecs = dv.getUint32(72, true);
  for (let d = 0; d < numDifatSecs && nextDifatSec < 0xfffffffc; d += 1) {
    const off = (nextDifatSec + 1) * sectorSize;
    if (off + sectorSize > bytes.length) break;
    const entriesPerSec = sectorSize / 4 - 1;
    for (let k = 0; k < entriesPerSec; k += 1) {
      const s = dv.getUint32(off + k * 4, true);
      if (s < 0xfffffffc) difat.push(s);
    }
    nextDifatSec = dv.getUint32(off + entriesPerSec * 4, true);
  }

  const fat: number[] = [];
  const intsPerSector = sectorSize / 4;
  for (const s of difat) {
    const off = (s + 1) * sectorSize;
    if (off + sectorSize > bytes.length) continue;
    for (let k = 0; k < intsPerSector; k += 1) {
      fat.push(dv.getUint32(off + k * 4, true));
    }
  }

  const readChain = (startSec: number, maxLen?: number): Uint8Array => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let sec = startSec;
    const visitedSecs = new Set<number>();
    while (
      sec < 0xfffffffc &&
      sec < fat.length &&
      !visitedSecs.has(sec) &&
      (maxLen === undefined || total < maxLen)
    ) {
      visitedSecs.add(sec);
      const off = (sec + 1) * sectorSize;
      if (off + sectorSize > bytes.length) break;
      chunks.push(bytes.subarray(off, off + sectorSize));
      total += sectorSize;
      sec = fat[sec];
    }
    const finalLen = maxLen !== undefined ? Math.min(total, maxLen) : total;
    const merged = new Uint8Array(finalLen);
    let pos = 0;
    for (const c of chunks) {
      const take = Math.min(c.length, finalLen - pos);
      if (take <= 0) break;
      merged.set(c.subarray(0, take), pos);
      pos += take;
    }
    return merged;
  };

  const dirBytes = readChain(firstDirSector);
  let visioDocBytes: Uint8Array | null = null;

  for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
    const entryDv = new DataView(
      dirBytes.buffer,
      dirBytes.byteOffset + off,
      128
    );
    const nameLen = entryDv.getUint16(64, true);
    if (nameLen <= 2 || nameLen > 64) continue;
    let name = '';
    for (let c = 0; c < nameLen - 2; c += 2) {
      name += String.fromCharCode(entryDv.getUint16(c, true));
    }
    const startSec = entryDv.getUint32(116, true);
    const streamSize = entryDv.getUint32(120, true);
    if (name === 'VisioDocument' && streamSize > 64) {
      visioDocBytes = readChain(startSec, streamSize);
      break;
    }
  }

  if (visioDocBytes && visioDocBytes.length > 0x36) {
    const vdv = new DataView(
      visioDocBytes.buffer,
      visioDocBytes.byteOffset,
      visioDocBytes.byteLength
    );
    const trOffset = vdv.getUint32(0x24 + 8, true);
    const trLen = vdv.getUint32(0x24 + 12, true);
    const trFmt = vdv.getUint16(0x24 + 16, true);

    const visitedStreams = new Set<string>();
    const walkStream = (data: Uint8Array, fmt: number, depth: number) => {
      if (depth > 7) return;
      collectReadableStringsFromBuffer(data, orderedOut, seen);

      if ((fmt & 0x10) !== 0 && data.length >= 16) {
        const dView = new DataView(
          data.buffer,
          data.byteOffset,
          data.byteLength
        );
        const shift = (fmt & 2) !== 0 ? 4 : 0;
        if (shift + 4 > data.length) return;
        const listOffset = dView.getUint32(shift, true) + shift;
        if (listOffset >= 0 && listOffset <= data.length - 12) {
          const count = dView.getUint32(listOffset, true);
          const ptrStart = listOffset + 8;
          if (
            count > 0 &&
            count < 5000 &&
            ptrStart + count * 18 <= data.length
          ) {
            for (let k = 0; k < count; k += 1) {
              const pBase = ptrStart + k * 18;
              const subOff = dView.getUint32(pBase + 8, true);
              const subLen = dView.getUint32(pBase + 12, true);
              const subFmt = dView.getUint16(pBase + 16, true);
              const key = `${subOff}:${subLen}`;
              if (
                subOff >= 0x30 &&
                subLen >= 4 &&
                subOff + subLen <= visioDocBytes!.length &&
                !visitedStreams.has(key)
              ) {
                visitedStreams.add(key);
                const rawSub = visioDocBytes!.subarray(subOff, subOff + subLen);
                const decSub =
                  (subFmt & 2) !== 0
                    ? decompressVisioLzssStream(rawSub)
                    : rawSub;
                walkStream(decSub, subFmt, depth + 1);
              }
            }
          }
        }
      }
    };

    if (
      trOffset >= 0x30 &&
      trLen >= 4 &&
      trOffset + trLen <= visioDocBytes.length
    ) {
      const trRaw = visioDocBytes.subarray(trOffset, trOffset + trLen);
      const trDec =
        (trFmt & 2) !== 0 ? decompressVisioLzssStream(trRaw) : trRaw;
      walkStream(trDec, trFmt, 0);
    }
  }

  // Barrido complementario sobre el contenedor completo por si incluye hojas Biff8/EMF en texto plano
  collectReadableStringsFromBuffer(bytes, orderedOut, seen);
  return orderedOut;
}
