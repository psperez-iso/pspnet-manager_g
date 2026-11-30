import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function collectFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full));
    } else if (/\.(ts|tsx|html|css)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('Auditoría estática de privacidad y ausencia de llamadas externas', () => {
  it('no incluye llamadas fetch, XMLHttpRequest, WebSocket, sendBeacon ni CDNs externas', () => {
    const projectRoot = path.resolve(__dirname, '../..');
    const files = [
      path.join(projectRoot, 'index.html'),
      ...collectFiles(path.join(projectRoot, 'src')),
    ];

    const forbiddenPatterns = [
      /\bfetch\s*\(/,
      /\bXMLHttpRequest\b/,
      /\bWebSocket\b/,
      /navigator\.sendBeacon/,
      /https?:\/\/(?!www\.w3\.org\/2000\/svg)/i,
    ];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf-8');
      for (const pattern of forbiddenPatterns) {
        expect(
          pattern.test(content),
          `Patrón de red prohibido (${pattern}) detectado en ${path.relative(projectRoot, file)}`
        ).toBe(false);
      }
    }
  });
});
