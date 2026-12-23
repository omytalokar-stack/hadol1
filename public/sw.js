const CACHE_NAME = 'zonefall-pwa-v1';
const APP_SHELL = [
  '/',
  '/manifest.webmanifest',
  '/icons/zonefall-192.png',
  '/icons/zonefall-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith('zonefall-pwa-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

function cacheOnMiss(event, request) {
  let cacheWrite = Promise.resolve();
  const responsePromise = caches.match(request).then((cached) => {
    if (cached) return cached;
    return fetch(request).then((response) => {
      if (response.ok && response.status === 200) {
        cacheWrite = caches.open(CACHE_NAME)
          .then((cache) => cache.put(request, response.clone()))
          .catch((error) => console.warn('Unable to cache app resource.', error));
      }
      return response;
    });
  });
  event.respondWith(responsePromise);
  event.waitUntil(
    responsePromise.then(() => cacheWrite).catch((error) => {
      console.warn('Unable to fetch app resource.', error);
    }),
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    let cacheWrite = Promise.resolve();
    const responsePromise = fetch(request)
      .then((response) => {
        if (response.ok) {
          cacheWrite = caches.open(CACHE_NAME)
            .then((cache) => cache.put('/', response.clone()))
            .catch((error) => console.warn('Unable to cache the app page.', error));
        }
        return response;
      })
      .catch(async () => (await caches.match(request)) || caches.match('/'));
    event.respondWith(responsePromise);
    event.waitUntil(
      responsePromise.then(() => cacheWrite).catch((error) => {
        console.warn('Unable to load the app page.', error);
      }),
    );
    return;
  }

  if (url.pathname.startsWith('/assets/') || ['script', 'style', 'image', 'font'].includes(request.destination)) {
    cacheOnMiss(event, request);
  }
});
