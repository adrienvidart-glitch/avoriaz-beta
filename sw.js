// Garde l'appli disponible sans réseau. Changer V à chaque nouvelle version des fichiers.
// Version bêta : ses copies portent le préfixe « avoriaz-beta- » et elle ne supprime
// QUE ses propres anciennes copies, jamais celles de la v9 servie depuis /avoriaz/.
const V = 'avoriaz-beta-11-2-altitude';
const SHELL = ["./tribu-live.js","./tribu-live.css",'./albert.js','./albert.css','./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png',
  './avz-config.js', './avz-cloud.js', './avz-cloud-ui.js', './avz-sync.js', './avz-sync-ui.js', './avz-tribu-data.js', './avz-tribu.js',
  './avz-orga-data.js', './avz-orga.js', './supabase-js-2.121.0.js'];

self.addEventListener('install', e => {
  // cache: 'reload' contourne le cache du navigateur pour récupérer la vraie nouvelle version.
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('avoriaz-beta-') && k !== V).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Séjour partagé (Supabase : données, connexion, temps réel) : jamais mis en cache ici.
  if (url.hostname.endsWith('.supabase.co') || url.hostname.endsWith('.supabase.in')) return;
  if (/^\/(rest|auth|realtime|storage|functions)\/v1\//.test(url.pathname)) return;
  // Prévisions : toujours le réseau. L'appli garde elle-même les dernières reçues.
  if (url.hostname === 'api.open-meteo.com') return;
  // Hymne : lu directement (l'appli en garde une copie après la première écoute).
  if (url.pathname.endsWith('.mp3')) return;
  const ours = url.origin === self.location.origin;
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  // Plan des pistes officiel : gardé sur le téléphone après le premier affichage.
  const map = url.hostname === 'backoffice.avoriaz.com' && /\.(jpe?g|png|webp)$/i.test(url.pathname);
  if (!ours && !fonts && !map) return;

  // La page et les scripts de l'appli : le réseau d'abord (pour voir tout de suite les
  // mises à jour), la copie gardée si le réseau ne répond pas en 4 secondes.
  const fresh = req.mode === 'navigate' || (ours && (url.pathname.endsWith('/') || /\.(html|js|css)$/.test(url.pathname)));
  if (fresh) {
    e.respondWith((async () => {
      const cache = await caches.open(V);
      const net = fetch(req, { cache: 'no-cache' }).then(r => { if (r && r.ok) cache.put(req, r.clone()); return r; });
      net.catch(() => {});
      try {
        return await Promise.race([net, new Promise((_, no) => setTimeout(() => no(new Error('lent')), 4000))]);
      } catch (err) {
        const hit = (await cache.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? await cache.match('./index.html') : null);
        return hit || net;
      }
    })());
    return;
  }

  // Icônes, manifeste, polices, plan : la copie gardée, sinon le réseau.
  e.respondWith(caches.open(V).then(async cache => {
    const hit = await cache.match(req, { ignoreSearch: ours });
    if (hit) return hit;
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
    return res;
  }));
});
