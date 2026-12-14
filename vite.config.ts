import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function pspnetOfflinePwaPlugin(): Plugin {
  return {
    name: 'pspnet-offline-pwa-sw',
    apply: 'build',
    generateBundle(_options, bundle) {
      const assetPaths = new Set<string>([
        './',
        './index.html',
        './manifest.webmanifest',
        './icons/pspnet-logo.svg',
        './icons/pspnet-maskable.svg',
        './manuales/Manual_Basico_Usuario_PSPnet_Manager.pdf',
        './manuales/Manual_Tecnico_Arquitectura_PSPnet_Manager.pdf',
      ]);

      for (const fileName of Object.keys(bundle)) {
        if (fileName === 'sw.js' || fileName.endsWith('.map')) continue;
        assetPaths.add(`./${fileName}`);
      }

      const precacheListJson = JSON.stringify(Array.from(assetPaths), null, 2);
      const buildVersionTag = `pspnet-offline-v0.7.13-${Object.keys(bundle).length}`;

      const swSource = [
        `const CACHE_NAME = ${JSON.stringify(buildVersionTag)};`,
        `const PRECACHE_ASSETS = ${precacheListJson};`,
        '',
        "self.addEventListener('install', (event) => {",
        '  self.skipWaiting();',
        '  event.waitUntil(',
        '    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS))',
        '  );',
        '});',
        '',
        "self.addEventListener('activate', (event) => {",
        '  event.waitUntil(',
        '    caches.keys().then((keys) =>',
        '      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))',
        '    ).then(() => self.clients.claim())',
        '  );',
        '});',
        '',
        "self.addEventListener('fetch', (event) => {",
        '  const req = event.request;',
        "  if (req.method !== 'GET') return;",
        '  const url = new URL(req.url);',
        '  if (url.origin !== self.location.origin) return;',
        '  event.respondWith(',
        '    caches.match(req, { ignoreSearch: true }).then((cached) => {',
        '      if (cached) return cached;',
        '      return fetch(req).then((netResp) => {',
        '        if (netResp && netResp.status === 200) {',
        '          const clone = netResp.clone();',
        '          caches.open(CACHE_NAME).then((c) => c.put(req, clone));',
        '        }',
        '        return netResp;',
        '      }).catch(() => {',
        "        if (req.mode === 'navigate') {",
        "          return caches.match('./index.html');",
        '        }',
        '        return Response.error();',
        '      });',
        '    })',
        '  );',
        '});',
        '',
      ].join('\n');

      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: swSource,
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), pspnetOfflinePwaPlugin()],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
