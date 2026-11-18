// Una base de datos de mentira más fiel que la de nube.js, para probar la sincronización entre dispositivos: filtra
// como PostgREST (eq, in, gt, gte, is), crea, junta (upsert), cambia y borra de verdad, borra en cascada, y con la
// versión 13 de schema.sql (v13) pone la hora de la nube (srv_at), deja rastro de lo borrado (deletions) y guarda el
// progreso con save_progress (gana lo respondido más tarde). Sin v13, esas columnas, la tabla y la función no existen.
// Se activa con mockCloud(page, { db: true }) y la comparten los dispositivos que reciben el mismo srv.

const KEYS = { progress: ['user_id', 'card_id'], review_log: ['user_id', 'day'], settings: ['user_id'] };
const keyOf = (t, r) => (KEYS[t] || ['id']).map(k => String(r[k])).join('|');
const OWNER = t => (['progress', 'review_events', 'review_log', 'settings'].includes(t) ? 'user_id' : 'owner');
const V13_COLS = ['srv_at', 'edited_at'];
const STAMPED = ['decks', 'cards', 'folders', 'tags', 'note_types', 'pages', 'progress', 'review_events'];

let tick = 0;
// Hora de la nube: siempre creciente (dos cambios seguidos no comparten hora)
export const nowIso = () => new Date(tick = Math.max(Date.now(), tick + 1)).toISOString();

function cmp(k, a, b) {
  if (k.endsWith('_at') || k === 'ts' || k === 'due' || k === 'last') return Date.parse(a) - Date.parse(b);
  if (typeof a === 'number') return a - Number(b);
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}
function matches(u, r) {
  for (const [k, v] of u.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue;
    const m = /^(eq|neq|gt|gte|lt|lte|in|is)\.(.*)$/.exec(v);
    if (!m) continue;
    const [, op, arg] = m, x = r[k];
    if (op === 'is') { if (arg === 'null' ? x != null : x == null) return false; continue; }
    if (op === 'in') { const list = arg.replace(/^\(|\)$/g, '').split(',').map(s => s.replace(/^"|"$/g, '')); if (!list.some(y => x != null && cmp(k, x, y) === 0)) return false; continue; }
    if (x == null) return false;
    const c = cmp(k, x, arg);
    if ((op === 'eq' && c !== 0) || (op === 'neq' && c === 0) || (op === 'gt' && !(c > 0)) || (op === 'gte' && !(c >= 0)) || (op === 'lt' && !(c < 0)) || (op === 'lte' && !(c <= 0))) return false;
  }
  return true;
}

export function initDb(srv, { v13 = true } = {}) {
  srv.db = true;
  srv.v13 = v13;
  srv.tables.pages ||= [];
  srv.tables.deletions = [];
  const at = '2026-01-01T00:00:00.000Z';
  for (const t of STAMPED) for (const r of srv.tables[t] || []) {
    if (['cards', 'folders', 'tags'].includes(t) && v13) r.updated_at ||= at;
    if (['decks', 'note_types', 'pages'].includes(t)) r.updated_at ||= at;
    if (v13) r.srv_at ||= at;
  }
  return srv;
}

function stampRow(srv, t, r) { if (srv.v13 && STAMPED.includes(t)) r.srv_at = nowIso(); return r; }
function removeRows(srv, t, rows) {
  const gone = new Set(rows.map(r => keyOf(t, r)));
  srv.tables[t] = (srv.tables[t] || []).filter(r => !gone.has(keyOf(t, r)));
  for (const r of rows) {
    if (srv.v13 && STAMPED.includes(t)) srv.tables.deletions.push({ owner: r[OWNER(t)], tbl: t, row_id: t === 'progress' ? r.card_id : r.id, srv_at: nowIso() });
    // En cascada, como en schema.sql
    if (t === 'decks') removeRows(srv, 'cards', (srv.tables.cards || []).filter(c => c.deck_id === r.id));
    if (t === 'cards') removeRows(srv, 'progress', (srv.tables.progress || []).filter(p => p.card_id === r.id));
    if (t === 'pages') for (const c of srv.tables.cards || []) if (c.page_id === r.id) { c.page_id = null; stampRow(srv, 'cards', c); }
  }
}

// ¿Pide una columna o tabla que solo existe con la versión 13?
export function missingV13(srv, t, u) {
  if (srv.v13) return false;
  if (t === 'deletions') return { status: 404, body: { code: 'PGRST205', message: `Could not find the table 'public.deletions'` } };
  const sel = u.searchParams.get('select') || '';
  const filt = [...u.searchParams.keys()];
  if (V13_COLS.some(c => sel.split(',').map(s => s.trim()).includes(c) || filt.includes(c))) return { status: 400, body: { code: '42703', message: 'column does not exist' } };
  return false;
}

// Devuelve { status, body } o null si no es de esta base de datos
export function dbRoute(srv, req, u, path) {
  const method = req.method(), headers = req.headers();
  const prefer = headers.prefer || '', one = (headers.accept || '').includes('vnd.pgrst.object');
  if (path === 'rpc/save_progress') {
    if (!srv.v13) return { status: 404, body: { code: 'PGRST202', message: 'Could not find the function' } };
    const { p } = req.postDataJSON();
    srv.writes.push(['rpc', 'save_progress', p]);
    const t = (srv.tables.progress ||= []), i = t.findIndex(x => keyOf('progress', x) === keyOf('progress', p));
    if (i < 0) t.push(stampRow(srv, 'progress', { ...p }));
    else if (!t[i].edited_at || !p.edited_at || Date.parse(t[i].edited_at) <= Date.parse(p.edited_at)) t[i] = stampRow(srv, 'progress', { ...t[i], ...p });
    return { status: 204, body: null };
  }
  if (path.startsWith('rpc/') || ['profiles', 'settings'].includes(path)) return null;
  const t = path;
  const miss = missingV13(srv, t, u);
  if (miss) return miss;
  const table = (srv.tables[t] ||= []);
  const reply = (rows, status = 200) => ({ status, body: prefer.includes('return=representation') || method === 'GET' ? (one ? rows[0] ?? null : rows) : null });
  if (method === 'GET') {
    (srv.gets ||= []).push(t + decodeURIComponent(u.search));
    let rows = table.filter(r => matches(u, r));
    const lim = Number(u.searchParams.get('limit'));
    if (lim) rows = rows.slice(0, lim);
    // (las columnas que se piden no se recortan, salvo las comprobaciones de versión de arriba)
    return reply(rows.map(r => ({ ...r })));
  }
  const body = req.postData() ? req.postDataJSON() : null;
  srv.writes.push([method, t, body]);
  if (method === 'POST') {
    const upsert = prefer.includes('resolution=') || u.searchParams.has('on_conflict');
    const ignore = prefer.includes('ignore-duplicates');
    const out = [];
    for (const b of Array.isArray(body) ? body : [body]) {
      const row = { ...b };
      if (!row.id && !KEYS[t]) row.id = globalThis.crypto.randomUUID();
      const i = table.findIndex(x => keyOf(t, x) === keyOf(t, row));
      if (i >= 0) {
        if (!upsert) return { status: 409, body: { code: '23505', message: 'duplicate key value violates unique constraint' } };
        if (ignore) continue;
        table[i] = stampRow(srv, t, { ...table[i], ...row });
        out.push(table[i]);
      } else {
        const r = stampRow(srv, t, { created_at: new Date().toISOString(), ...(['decks', 'note_types', 'pages'].includes(t) || (srv.v13 && ['cards', 'folders', 'tags'].includes(t)) ? { updated_at: new Date().toISOString() } : {}), ...row });
        table.push(r);
        out.push(r);
      }
    }
    return reply(out.map(r => ({ ...r })), 201);
  }
  if (method === 'PATCH') {
    const rows = table.filter(r => matches(u, r));
    for (const r of rows) stampRow(srv, t, Object.assign(r, body));
    return reply(rows.map(r => ({ ...r })));
  }
  if (method === 'DELETE') {
    const rows = table.filter(r => matches(u, r));
    removeRows(srv, t, rows);
    return reply(rows);
  }
  return null;
}
