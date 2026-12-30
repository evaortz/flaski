// Service worker: guarda la app para que abra rápido y sin conexión.
// Cuando cambies cualquier archivo de la app, sube el número de versión
// para que los móviles descarguen la versión nueva.
const VERSION = 'flaski-v267';
const STROKES = 'flaski-strokes-v1';
const FONTS = 'flaski-fonts-v1';
const JA = 'flaski-ja-v1';      // datos de japonés (data/ja/): se guardan la primera vez que se piden
const SHELL = [
  './',
  './index.html',
  './css/app.css', './css/fonts.css',
  './fonts/atkinson-400-latin.woff2', './fonts/atkinson-400-latin-ext.woff2', './fonts/atkinson-700-latin.woff2', './fonts/atkinson-700-latin-ext.woff2',
  './fonts/atkinson-400-italic-latin.woff2', './fonts/atkinson-400-italic-latin-ext.woff2', './fonts/atkinson-700-italic-latin.woff2', './fonts/atkinson-700-italic-latin-ext.woff2',
  './fonts/gochi-hand-400-latin.woff2', './fonts/mi-letra.woff2', './fonts/mi-letra-script.woff2', './fonts/inter-latin.woff2', './fonts/inter-latin-ext.woff2',
  './fonts/general-sans-500.woff2', './fonts/general-sans-600.woff2', './fonts/general-sans-700.woff2',
  './js/app.js',
  './js/comun.js', './js/pantallas/cuenta.js', './js/pantallas/inicio.js', './js/pantallas/estudio.js', './js/pantallas/mazos.js', './js/pantallas/biblioteca.js', './js/pantallas/explorar.js', './js/pantallas/apuntes.js', './js/pantallas/apuntes-tablas.js', './js/pantallas/apuntes-barra.js', './js/pantallas/apuntes-revisar.js', './js/pantallas/apuntes-pregunta.js', './js/pantallas/apuntes-ayuda.js', './js/pantallas/apuntes-ia.js', './js/pantallas/sugerencias.js', './js/pantallas/sugerencias-mazo.js', './js/pantallas/perfil.js', './js/pantallas/editor.js', './js/pantallas/amigos.js', './js/pantallas/pruebas.js', './js/pantallas/mapa.js', './js/pantallas/apuntes-repaso.js', './js/pantallas/plan.js', './js/pantallas/simulacro.js', './js/pantallas/papelera.js', './js/pantallas/borrar-cuenta.js',
  './js/api.js', './js/push.js', './js/plan.js',
  './js/srs.js',
  './js/tanda.js',
  './js/atrasos.js',
  './js/plan2.js', './js/plan2-migrar.js', './js/plan2-app.js', './js/pantallas/plan-tiempo.js', './css/plan2.css', './css/ja.css', './js/pantallas/ja-tanda.js', './js/pantallas/ja-kanji.js', './js/pantallas/ja-kana.js', './js/ja/kana.js', './js/ja/pintar.js', './js/pantallas/ja-frase.js', './js/pantallas/ja-leer.js', './js/ja/leer.js', './js/pantallas/ja-nivel.js', './js/pantallas/ja-examen.js', './js/pantallas/ja-curso.js', './js/pantallas/ja-intro.js', './js/ja/niveles.js', './js/ja/trampas.js',
  './js/pantallas/plan-ui.js', './js/pantallas/plan-inicio.js', './js/pantallas/plan-examen.js', './js/pantallas/plan-nuevo.js', './js/pantallas/plan-reparto.js', './js/pantallas/plan-hojas.js', './js/pantallas/plan-ajustes.js', './js/pantallas/plan-acciones.js', './js/pantallas/plan-guardar.js', './js/pantallas/plan-tema.js', './js/pantallas/plan-semana.js',
  './js/prefs.js',
  './js/stats.js',
  './js/rows.js', './js/modo.js',
  './js/csv.js',
  './js/charts.js',
  './js/org.js',
  './js/emoji-picker.js',
  './js/cardtypes.js',
  './js/tts.js',
  './js/handwriting.js',
  './js/icons.js', './js/dibujos.js', './js/primera-vez.js',
  './js/ja/texto.js', './js/ja/datos.js', './js/ja/lecturas.js', './js/ja/verbos.js', './js/ja/palabras.js', './js/ja/particulas.js', './js/ja/saber.js',
  './img/novedades/flaski-asi-es.jpg',   // el póster del vídeo de Novedades (el .mp4, no: ver el fetch de abajo)
  './temas/constitucion-titulo-preliminar.md', './temas/por-que-se-te-olvidan-las-cosas.md', './temas/tema-curva-olvido.svg', './temas/tema-repasos.svg',
  './js/vendor/hanzi-writer.min.js',
  './js/vendor/supabase.js',
  './js/outbox.js',
  './js/sync.js',
  './js/snapshot.js',
  './js/notes.js',
  './js/pages.js', './js/mapa.js', './js/entender.js',
  './js/feel.js', './js/sha256.js',
  './js/media.js',
  './js/anki.js',
  './js/friends.js',
  './js/fsrs.js',
  './js/suggest.js', './js/inline.js', './js/liveedit.js', './js/paste.js', './js/notesio.js', './js/news.js',
  './js/pdf.js',
  './js/zip.js',
  './js/sqlite.js',
  './js/vendor/fzstd.js',
  './js/onboarding.js',
  './FORMATO-IA.md',
  './data/emoji.json',
  './js/backend-local.js',
  './js/backend-supabase.js',
  './decks/index.json',
  './js/config.js',
  './manifest.webmanifest',
  './icons/favicon.svg', './icons/favicon-32.png', './icons/flaski-icono-180.png',
  './icons/flaski-icono-192.png', './icons/flaski-icono-512.png', './icons/flaski-icono-maskable-192.png', './icons/flaski-icono-maskable-512.png', './icons/flaski-icono.svg',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(f => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== STROKES && k !== FONTS && k !== JA).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Datos de japonés (kanji y diccionario troceado): solo se piden si hay listas de japonés. La primera vez se
// guardan y desde entonces funcionan sin conexión (si cambian, se sube JA)
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.includes('/data/ja/')) return;
  e.respondWith(caches.open(JA).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.ok) c.put(e.request, res.clone());
    return res;
  }));
});

// Trazos de kanji/hanzi (jsDelivr): nunca cambian, así que se guardan la primera vez
// y desde entonces funcionan sin conexión.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method === 'GET' && u.hostname === 'cdn.jsdelivr.net' && u.pathname.includes('hanzi-writer-data')) {
    e.respondWith(caches.open(STROKES).then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }));
  }
});

// Klee One (Google Fonts): su hoja de estilos, primero la red y si falla la guardada; los archivos de la
// fuente no cambian, así que se guardan la primera vez y desde entonces funcionan sin conexión.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.hostname === 'fonts.googleapis.com' && u.search.includes('Klee+One')) {
    e.respondWith(caches.open(FONTS).then(c => fetch(e.request)
      .then(res => { if (res.ok) c.put(e.request, res.clone()); return res; })
      .catch(() => c.match(e.request).then(r => r || Response.error()))));
  } else if (u.hostname === 'fonts.gstatic.com' && u.pathname.startsWith('/s/kleeone/')) {
    e.respondWith(caches.open(FONTS).then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok || res.type === 'opaque') c.put(e.request, res.clone());
      return res;
    }));
  }
});

// Lo de esta misma versión (los módulos y estilos con «?v=» igual que la de aquí, y las fuentes) sale de la copia guardada
// sin preguntar a la red: no cambia hasta que cambie VERSION, y así la app no espera a cien respuestas para abrirse.
const V = VERSION.replace('flaski-v', '');
const sameVersion = u => u.searchParams.get('v') === V || /\/fonts\/[^/]+\.woff2$/.test(u.pathname);
const saved = req => caches.open(VERSION).then(async c => (await c.match(req)) || c.match(req, { ignoreSearch: true }));
// La página se pide siempre a la red (es la que trae la versión nueva), pero con mala cobertura no se espera más que esto
const PAGE_WAIT = 3000;

// Archivos de la propia app: primero la red (para tener siempre lo último), si falla, la copia guardada.
// A la red se pregunta siempre (cache: 'no-cache'): una copia vieja en la caché del navegador mezclaría
// módulos de dos versiones. Todo lo demás (Supabase, otras fuentes, librerías) va directo a la red.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Los vídeos (img/novedades/*.mp4) no pasan por aquí ni se guardan: van directos a la red, sin respondWith.
  // Safari en el iPhone los pide por trozos (cabecera Range) y una respuesta entera sacada de la caché no se reproduce
  if (url.pathname.endsWith('.mp4')) return;
  if (url.pathname.includes('/data/ja/')) return;   // (los datos de japonés, en su caché: arriba)
  // (una petición de navegación no se puede copiar con opciones: se pide por su dirección)
  const page = e.request.mode === 'navigate';
  const fresh = () => (page ? fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(e.request, { cache: 'no-cache' })).then(res => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(VERSION).then(c => c.put(e.request, copy));
    }
    return res;
  });
  const last = () => saved(e.request).then(r => r || caches.match('./index.html')).then(r => r || Response.error());
  if (sameVersion(url)) return e.respondWith(saved(e.request).then(r => r || fresh()).catch(last));
  const net = fresh();
  if (!page) return e.respondWith(net.catch(last));
  e.respondWith(new Promise(ok => {
    const t = setTimeout(() => saved(e.request).then(r => r && ok(r)), PAGE_WAIT);
    net.then(ok, () => ok(last())).finally(() => clearTimeout(t));
  }));
});

// Recordatorio diario: el aviso llega aunque la app esté cerrada (ver js/push.js)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Flaski', {
    body: d.body || 'Tienes tarjetas por repasar.', tag: d.tag || 'flaski', renotify: false,
    icon: './icons/flaski-icono-192.png', badge: './icons/favicon-32.png', data: { url: d.url || './' },
  }));
});
// Al tocar el aviso: la app, si ya está abierta; si no, se abre
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => c.url.startsWith(self.registration.scope));
    return open ? open.focus() : self.clients.openWindow(url);
  }));
});
