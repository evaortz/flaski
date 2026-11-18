// Supabase de mentira para probar el modo con cuentas sin tocar la base de datos real:
// una sesión ya iniciada en el navegador y una API REST en memoria.
import { expect } from '@playwright/test';
import { initDb, dbRoute, missingV13 } from './nube-db.js';

export const UID = '11111111-1111-4111-8111-111111111111';
const URL = 'https://test.supabase.co';
const CONFIG = `export const SUPABASE_URL = '${URL}';
export const SUPABASE_ANON_KEY = 'clave-de-prueba';
export const APP_NAME = 'Flaski';
`;

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const exp = Math.floor(Date.now() / 1000) + 24 * 3600;
const JWT = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UID, role: 'authenticated', aud: 'authenticated', exp })}.firma`;
const SESSION = {
  access_token: JWT, token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: 'refresco',
  user: { id: UID, email: 'prueba@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
};

const DECK = { id: 'd0000000-0000-4000-8000-000000000001', owner: UID, name: 'Turco en la nube', description: '', created_at: '2026-01-01T00:00:00Z', tags: [], is_public: false };
const card = (n, q, a) => ({ id: `c000000${n}-0000-4000-8000-000000000001`, deck_id: DECK.id, owner: UID, front: q, back: a, note: '', position: n, note_id: `n${n}`, type_id: 'basic', template: 't1', fields: { q, a }, hint: '', tags: [] });

// Monta el servidor falso en la página. Devuelve su estado: lo recibido y un interruptor de red.
// Opciones: db (una base de datos más fiel, ver nube-db.js; v13: false, sin la versión 13 de schema.sql),
// srv (el de otro dispositivo, para compartir la nube) y dev (el nombre de este dispositivo: srv.off[dev] le corta la red)
export async function mockCloud(page, { db = false, v13 = true, srv: shared = null, dev = '' } = {}) {
  const srv = shared || {
    reachable: true,
    tables: { decks: [DECK], cards: [card(1, 'ev', 'casa'), card(2, 'kapı', 'puerta'), card(3, 'su', 'agua')], progress: [], review_log: [], folders: [], tags: [], note_types: [], review_events: [] },
    writes: [],   // [método, tabla, cuerpo]
    files: new Map(),   // Storage: ruta → { body, type }
    // Amigos: lo que devuelven las funciones de schema.sql (missing: como si faltara ejecutarlo)
    social: { code: 'EVA7K2QX', share: true, friends: [], requests: [], cheers: [], result: 'sent', missing: false },
  };
  if (db && !srv.db) initDb(srv, { v13 });
  srv.off ||= {};
  await page.route('**/js/config.js*', r => r.fulfill({ contentType: 'text/javascript', body: CONFIG }));
  await page.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, ['sb-test-auth-token', JSON.stringify(SESSION)]);
  await page.route(`${URL}/**`, async route => {
    if (!srv.reachable || (dev && srv.off[dev])) return route.abort('internetdisconnected');
    const req = route.request();
    const u = new globalThis.URL(req.url());
    const path = u.pathname.replace('/rest/v1/', '');
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, body: '' });
    // Storage: listar la carpeta de la cuenta (al borrarla) y borrar
    if (/^\/storage\/v1\/object\/list\//.test(path)) {
      const { prefix = '' } = req.postDataJSON() || {};
      if (srv.storageDown) return route.abort('internetdisconnected');
      return json([...srv.files.keys()].filter(k => k.startsWith(`media/${prefix}/`)).map(k => ({ id: k, name: k.split('/').pop() })));
    }
    // Storage: subir y descargar archivos (las imágenes)
    const obj = /^\/storage\/v1\/object\/(?:authenticated\/)?(.+)$/.exec(path);
    if (obj) {
      const key = decodeURIComponent(obj[1]);
      // Borrar: DELETE /storage/v1/object/<almacén> con { prefixes: [rutas] }
      if (req.method() === 'DELETE') {
        if (srv.storageDown) return route.abort('internetdisconnected');   // la red falla justo al borrar
        const gone = (req.postDataJSON()?.prefixes || []).map(p => `${key}/${p}`).filter(k => srv.files.delete(k));
        return json(gone.map(name => ({ name })));
      }
      if (req.method() === 'GET') {
        const f = srv.files.get(key);
        return f ? route.fulfill({ status: 200, contentType: f.type, body: f.body }) : json({ statusCode: '404', error: 'not_found', message: 'Object not found' }, 400);
      }
      srv.files.set(key, { body: req.postDataBuffer(), type: req.headers()['content-type'] || '' });
      return json({ Key: key, Id: key });
    }
    if (path.startsWith('/auth/')) return json({ message: 'no disponible en las pruebas' }, 400);
    if (path === 'rpc/bump_review_log') {
      const { p_day, p_delta } = req.postDataJSON();
      srv.writes.push(['rpc', 'bump_review_log', { p_day, p_delta }]);
      return json(srv.writes.filter(w => w[1] === 'bump_review_log' && w[2].p_day === p_day).reduce((s, w) => s + w[2].p_delta, 0));
    }
    const SOCIAL = { my_social: () => [{ code: srv.social.code, share: srv.social.share }], friend_summary: () => srv.social.friends,
      friend_requests: () => srv.social.requests, my_cheers: () => srv.social.cheers, recent_cheers: () => srv.social.recent || srv.social.cheers, request_friend: () => srv.social.result };
    const fn = path.startsWith('rpc/') ? path.slice(4) : '';
    // Borrar la cuenta (srv.deleteFails: la función falla)
    if (fn === 'delete_my_account') {
      srv.writes.push(['rpc', fn, null]);
      return srv.deleteFails ? json({ code: 'P0001', message: 'la base de datos no responde' }, 500) : route.fulfill({ status: 204, body: '' });
    }
    if (['my_social', 'friend_summary', 'friend_requests', 'my_cheers', 'recent_cheers', 'request_friend', 'respond_friend', 'remove_friend', 'block_friend', 'unblock_friend', 'send_cheer', 'set_share'].includes(fn)) {
      if (srv.social.missing) return json({ code: 'PGRST202', message: 'Could not find the function' }, 404);
      srv.writes.push(['rpc', fn, req.postData() ? req.postDataJSON() : null]);
      return json(SOCIAL[fn] ? SOCIAL[fn]() : null);
    }
    const method = req.method();
    if (srv.db) {
      const r = dbRoute(srv, req, u, path);
      if (r) return r.body === null ? route.fulfill({ status: r.status, body: '' }) : json(r.body, r.status);
    } else {
      // Sin db, una base de datos aún sin la versión 13 de schema.sql (sincronizar)
      if (path === 'rpc/save_progress') return json({ code: 'PGRST202', message: 'Could not find the function' }, 404);
      const miss = missingV13(srv, path, u);
      if (miss) return json(miss.body, miss.status);
    }
    // Apuntes: con sus filtros (id=eq.…, updated_at=in.(…)), para guardar sobre una versión y ver si otro la cambió
    const match = r => [...u.searchParams].every(([k, v]) => {
      if (!(k in r)) return true;
      const eq = /^eq\.(.*)$/.exec(v), inn = /^in\.\((.*)\)$/.exec(v);
      const same = (a, b) => (k.endsWith('_at') ? +new Date(a) === +new Date(b) : String(a) === String(b));
      if (eq) return same(r[k], eq[1]);
      if (inn) return inn[1].split(',').map(x => x.replace(/^"|"$/g, '')).some(x => same(r[k], x));
      return true;
    });
    if (path === 'pages') {
      srv.tables.pages ||= [];
      if (srv.failWrite && method !== 'GET' && path === srv.failWrite.path) return json(srv.failWrite.body, srv.failWrite.status || 400);
      if (method === 'GET') { const rows = srv.tables.pages.filter(match); return (req.headers().accept || '').includes('vnd.pgrst.object') ? json(rows[0] || null) : json(rows); }
      const body = req.postData() ? req.postDataJSON() : null;
      srv.writes.push([method, path, body]);
      let rows = [];
      if (method === 'POST') for (const b of Array.isArray(body) ? body : [body]) {
        const i = b.id ? srv.tables.pages.findIndex(x => x.id === b.id) : -1;
        const r = i >= 0 ? { ...srv.tables.pages[i], ...b } : { id: globalThis.crypto.randomUUID(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...b };
        if (i >= 0) srv.tables.pages[i] = r; else srv.tables.pages.push(r);
        rows.push(r);
      }
      if (method === 'PATCH') { rows = srv.tables.pages.filter(match); rows.forEach(r => Object.assign(r, body)); }
      if (method === 'DELETE') srv.tables.pages = srv.tables.pages.filter(r => !match(r));
      const one = (req.headers().accept || '').includes('vnd.pgrst.object');
      return (req.headers().prefer || '').includes('return=representation') ? json(one ? rows[0] : rows, method === 'POST' ? 201 : 200) : route.fulfill({ status: method === 'DELETE' ? 204 : 201, body: '' });
    }
    // srv.failWrite = { path, status, body }: esa escritura falla con ese error de Supabase
    if (srv.failWrite && method !== 'GET' && path === srv.failWrite.path) return json(srv.failWrite.body, srv.failWrite.status || 400);
    if (method === 'GET') {
      const single = (req.headers().accept || '').includes('vnd.pgrst.object');
      if (path === 'profiles') return json(single ? { id: UID, display_name: 'Prueba' } : [{ id: UID, display_name: 'Prueba' }]);
      // Los ajustes: los últimos guardados (srv.settings; al principio, los de siempre)
      if (path === 'settings') { const row = srv.settings || { new_per_day: 15, prefs: {} }; return single ? json(row) : json([row]); }
      // (con sus filtros: al cambiar una fila se pide antes tal como está)
      const rows = (srv.tables[path] || []).filter(match);
      return single ? json(rows[0] ?? null) : json(rows);
    }
    srv.writes.push([method, path, req.postData() ? req.postDataJSON() : null]);
    if (path === 'settings' && method === 'POST') { const b = req.postDataJSON(); srv.settings = { ...(srv.settings || {}), ...(Array.isArray(b) ? b[0] : b) }; }
    // Carpetas: si se pide la fila de vuelta (insert/update + select), se guarda en la tabla y se devuelve
    if ((req.headers().prefer || '').includes('return=representation') && ['POST', 'PATCH'].includes(method)) {
      srv.tables[path] ||= [];
      const body = req.postDataJSON(), single = (req.headers().accept || '').includes('vnd.pgrst.object');
      let rows;
      if (method === 'POST') {
        rows = (Array.isArray(body) ? body : [body]).map(r => ({ id: globalThis.crypto.randomUUID(), created_at: new Date().toISOString(), ...r }));
        srv.tables[path].push(...rows);
      } else {
        const id = /^eq\.(.+)$/.exec(u.searchParams.get('id') || '')?.[1];
        rows = srv.tables[path].filter(r => r.id === id);
        rows.forEach(r => Object.assign(r, body));
      }
      return json(single ? rows[0] : rows, method === 'POST' ? 201 : 200);
    }
    return route.fulfill({ status: method === 'DELETE' ? 204 : 201, body: '' });
  });
  return srv;
}

export async function openCloud(page) {
  await page.goto('/');
  // Con muchas pruebas a la vez, arrancar puede tardar más de lo normal
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#main :is(.spin, .skel)')).toHaveCount(0);
}

export const sent = (srv, table) => srv.writes.filter(w => w[1] === table);
