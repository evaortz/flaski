// Abrir la app con el service worker de verdad: lo de la versión que ya tienes sale de la copia guardada (sin pedir los
// módulos a la red), una versión nueva llega a la primera y, si el servidor no contesta, se abre igual
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const LOCAL = "export const SUPABASE_URL = '';\nexport const SUPABASE_ANON_KEY = '';\nexport const APP_NAME = 'Flaski';\n";

// Un servidor propio, para contar lo que se pide, publicar «otra versión» y dejar de contestar
async function server() {
  const st = { asked: [], v: 0, title: 'Flaski', mute: false };
  const srv = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    st.asked.push(req.url);
    if (st.mute) return;   // no contesta nunca
    try {
      let body = path === '/js/config.js' ? LOCAL : await readFile(join(ROOT, path === '/' ? 'index.html' : path));
      if (st.v && path === '/') body = String(body).replace(/var V = '\d+'/, `var V = '${st.v}'`).replace(/\.css\?v=\d+/g, `.css?v=${st.v}`);
      if (st.v && path === '/sw.js') body = String(body).replace(/flaski-v\d+/, `flaski-v${st.v}`);
      if (path === '/js/config.js') body = body.replace('Flaski', st.title);
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || (path === '/' ? 'text/html' : 'application/octet-stream'), 'cache-control': 'public,max-age=0,must-revalidate' });
      res.end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(r => srv.listen(0, r));
  return Object.assign(st, { url: `http://localhost:${srv.address().port}/`, close: () => { srv.closeAllConnections(); srv.close(); } });
}
const ready = page => expect(page.locator('#main')).toContainText('Todavía no tienes listas', { timeout: 20000 });
// El service worker (de esa versión) ya manda en la página y solo queda su copia
const installed = (page, v = '\\d+') => expect.poll(() => page.evaluate(async v => {
  const old = (await caches.keys()).filter(k => /^flaski-v\d/.test(k));
  return !!navigator.serviceWorker.controller && old.length === 1 && new RegExp(`^flaski-v${v}$`).test(old[0]) && (await navigator.serviceWorker.getRegistration()).active?.state === 'activated';
}, String(v)), { timeout: 20000 }).toBe(true);
async function firstVisit(page, st) {
  await page.addInitScript(() => { try { localStorage.setItem('flaski-intro-done', '1'); localStorage.setItem('flaski-news-seen', 'never'); } catch {} });
  await page.route(/googleapis|gstatic|jsdelivr/, r => r.abort());
  await page.goto(st.url);
  await ready(page);
  await installed(page);
}
const code = st => st.asked.filter(u => /\.(js|css|woff2)(\?|$)/.test(u) && !u.startsWith('/sw.js'));

test('la segunda vez no pide a la red ni un módulo, estilo o fuente; una versión nueva llega a la primera', async ({ page }, info) => {
  test.skip(info.project.name !== 'movil');
  const st = await server();
  try {
    await firstVisit(page, st);
    st.asked = [];
    await page.reload();
    await ready(page);
    expect(st.asked).toContain('/');
    expect(code(st)).toEqual([]);
    // Se publica otra versión: la siguiente vez ya sale la nueva, y la de después vuelve a abrirse sin pedir nada
    st.v = 99999; st.title = 'Flaski nueva';
    await page.reload();
    await ready(page);
    await expect(page).toHaveTitle('Flaski nueva');
    await installed(page, 99999);
    st.asked = [];
    await page.reload();
    await ready(page);
    await expect(page).toHaveTitle('Flaski nueva');
    expect(code(st)).toEqual([]);
  } finally { st.close(); }
});

test('si el servidor no contesta (mala cobertura), se abre con lo guardado en unos segundos', async ({ page }, info) => {
  test.skip(info.project.name !== 'movil');
  const st = await server();
  try {
    await firstVisit(page, st);
    st.mute = true;
    const t = Date.now();
    await page.reload({ waitUntil: 'commit' });
    await ready(page);
    expect(Date.now() - t).toBeLessThan(9000);
  } finally { st.close(); }
});
