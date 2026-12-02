/* App shell only. Business responses and uploaded files always use the network. */
const SHELL_VERSION = 'panda-shell-dev';
const SHELL_URLS = [
  '/',
  '/index.html',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/logo.svg',
  '/manifest.webmanifest',
];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_VERSION).then((cache) => cache.addAll(SHELL_URLS)));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('panda-shell-') && key !== SHELL_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    url.origin !== self.location.origin ||
    event.request.method !== 'GET' ||
    /^\/(api|mcp)(\/|$)/.test(url.pathname)
  )
    return;
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(() =>
        caches.open(SHELL_VERSION).then((cache) => cache.match('/index.html'))
      )
    );
    return;
  }
  if (!SHELL_URLS.includes(url.pathname) || url.search) return;
  event.respondWith(
    caches
      .open(SHELL_VERSION)
      .then((cache) => cache.match(event.request).then((cached) => cached || fetch(event.request)))
  );
});
