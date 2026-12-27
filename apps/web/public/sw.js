/* STREAMX service worker — installability only (v1.0.20 PWA round).
   Deliberately NO caching: pages, API, posters and video always come
   from the network exactly as without a worker, so a deploy can never
   serve a stale shell. The fetch handler exists because Android
   Chrome only offers a real install (standalone WebAPK, app-feel)
   when a service worker with a fetch handler is registered; without
   it "Add to Home Screen" is just a browser shortcut. Only page
   navigations are handled; media/API/subresource requests bypass
   the worker untouched (range/streaming safe). */
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request));
});
