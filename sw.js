// Copie locale d'abord : l'app s'ouvre sans réseau. Changer APP à chaque version publiée.
// Le cache est partagé avec la cinémathèque (même domaine) : ne toucher qu'aux noms « heures- ».
const APP = 'heures-v25';
const SHELL = ['./', 'style.css', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'fonts/bricolage.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('heures-') && k !== APP) await caches.delete(k);
  await self.clients.claim();
})()));
async function refill(c, req) { // la cinémathèque efface les caches des autres applis à ses mises à jour : on refait la copie locale
  const r = await fetch(req);
  if (r.ok && !(await c.keys()).length) c.addAll(SHELL).catch(() => {});
  return r;
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (e.request.url.endsWith('.ics')) return; // le rappel doit s'ouvrir dans le calendrier, pas dans l'app
  e.respondWith((async () => {
    const c = await caches.open(APP);
    return await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }) || refill(c, e.request);
  })());
});
