/* Served at /app/sw.js after nicespaceship.ai moved to laforgeos.com (see
   _redirects). It replaces the installed worker, deletes its caches,
   unregisters itself and reloads the open pages, which then follow the
   forward to La Forge. */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
    await self.registration.unregister();
    const pages = await self.clients.matchAll({ type: 'window' });
    await Promise.all(pages.map((page) => page.navigate(page.url).catch(() => {})));
  })());
});
