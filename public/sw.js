const CACHE_NAME = 'pspnet-offline-dev-v0.7.12';
const CORE_ASSETS = ['./', './index.html', './manifest.webmanifest', './icons/pspnet-logo.svg', './icons/pspnet-maskable.svg', './manuales/Manual_Basico_Usuario_PSPnet_Manager.pdf', './manuales/Manual_Tecnico_Arquitectura_PSPnet_Manager.pdf'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS).catch(() => undefined))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});
