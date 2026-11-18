// Sincronizar entre dispositivos: lo que se decide sin red ni base de datos, para poder probarlo aparte (en Node).
//  - Cómo queda una fila nueva creada sin conexión (con lo que pondría la base de datos).
//  - Juntar un cambio con lo que hay en la nube: campo a campo, y si los dos tocaron lo mismo, gana lo más reciente.
//  - Juntar dos versiones de un apunte bloque a bloque.
//  - Aplicar lo que ha cambiado en la nube (solo lo nuevo) sobre la copia de este dispositivo.

// ¿Son el mismo valor? Sin importar el orden de las claves (la base de datos las reordena en jsonb), null y
// undefined valen igual y las fechas se comparan como fechas
const DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d/;
function canon(v) {
  if (v === undefined || v === null) return 'null';
  if (typeof v === 'string' && DATE.test(v)) { const t = Date.parse(v); return Number.isNaN(t) ? JSON.stringify(v) : `@${t}`; }
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (typeof v === 'object') return `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
export const same = (a, b) => canon(a) === canon(b);
export const stamp = v => { const t = typeof v === 'number' ? v : Date.parse(v || ''); return Number.isNaN(t) ? 0 : t; };

/* ---------------- Filas nuevas ---------------- */
// Lo que la base de datos pone por defecto en cada tabla (supabase/schema.sql): una fila creada sin conexión queda
// igual que si hubiera vuelto del servidor
export const TABLES = ['decks', 'cards', 'folders', 'tags', 'note_types', 'pages'];
export function fillRow(table, row, uid, now = Date.now()) {
  const at = new Date(now).toISOString(), pos = now / 1000;
  const base = {
    decks: { name: '', description: '', is_public: false, source: '', folder_id: null, icon: '', color: '', tags: [], pinned: false, archived: false, types: [], options: {}, updated_at: at },
    cards: { note: '', position: pos, note_id: null, type_id: 'basic', template: 't1', fields: {}, hint: '', tags: [], page_id: null, block_id: null },
    folders: { parent_id: null, name: '', icon: '', color: '', position: pos },
    tags: { name: '', color: 'gray' },
    note_types: { name: '', icon: '', description: '', fields: [], templates: [], updated_at: at },
    pages: { title: '', icon: '', deck_id: null, folder_id: null, blocks: [], tags: [], updated_at: at },
  }[table] || {};
  return { ...base, owner: uid, created_at: at, ...row };
}

/* ---------------- Juntar un cambio ---------------- */
// cur: la fila de la nube; old: lo que había aquí en esos campos antes de cambiarlos; fields: el cambio;
// editedAt: cuándo se hizo aquí. Un campo que en la nube sigue como estaba (o ya tiene lo nuevo) se cambia sin más.
// Si otro dispositivo también lo cambió, gana lo más reciente (sin fecha en la nube, lo de aquí).
// Devuelve { apply: lo que hay que escribir, lost: los campos en los que gana la nube }
export function mergeFields(cur, old, fields, editedAt) {
  const theirsAt = stamp(cur?.updated_at), apply = {}, lost = [];
  for (const [k, v] of Object.entries(fields)) {
    if (k === 'updated_at') continue;
    const now = cur?.[k];
    if (same(now, v)) continue;
    const untouched = old && k in old && same(now, old[k]);
    if (untouched || !theirsAt || stamp(editedAt) >= theirsAt) apply[k] = v; else lost.push(k);
  }
  return { apply, lost };
}

/* ---------------- Juntar dos versiones de un apunte ---------------- */
// base: la versión de la nube sobre la que se editó aquí; mine: la de aquí; theirs: la que hay ahora en la nube.
// Cada bloque tiene un id que no cambia al editarlo: lo que solo cambió un lado se queda tal cual. Si los dos
// cambiaron el mismo bloque (o el mismo título, o reordenaron distinto), no se puede juntar: { ok: false }
const PAGE_FIELDS = ['title', 'icon', 'deck_id', 'folder_id', 'tags'];
function pick3(b, m, t) {
  if (same(m, b)) return { v: t };
  if (same(t, b) || same(m, t)) return { v: m };
  return null;
}
export function mergePage(base, mine, theirs) {
  if (!base || !mine || !theirs) return { ok: false };
  const out = { ...theirs };
  for (const k of PAGE_FIELDS) {
    if (!(k in mine) && !(k in theirs)) continue;
    const r = pick3(base[k], mine[k], theirs[k]);
    if (!r) return { ok: false, why: k };
    out[k] = r.v;
  }
  const list = x => (Array.isArray(x?.blocks) ? x.blocks : []);
  const byId = l => new Map(list(l).map(b => [b.id, b]));
  const B = byId(base), M = byId(mine), T = byId(theirs);
  const keep = new Map();   // id → bloque que queda
  for (const id of new Set([...B.keys(), ...M.keys(), ...T.keys()])) {
    const b = B.get(id), m = M.get(id), t = T.get(id);
    if (!b) { if (m && t && !same(m, t)) return { ok: false, why: 'bloque nuevo distinto' }; keep.set(id, m || t); continue; }
    const r = pick3(b, m, t);
    if (!r) return { ok: false, why: `bloque ${id}` };
    if (r.v) keep.set(id, r.v);
  }
  // El orden: el del lado que reordenó (si reordenaron los dos y distinto, no se junta). Lo nuevo del otro lado
  // va detrás del bloque que lo precedía allí
  const order = l => list(l).map(b => b.id);
  const common = (ids, other) => ids.filter(id => other.has(id));
  const bo = order(base), mo = order(mine), to = order(theirs);
  const moved = (o, set) => !same(common(o, B), common(bo, set));
  const mMoved = moved(mo, M), tMoved = moved(to, T);
  if (mMoved && tMoved) {
    const all = new Set([...M.keys()].filter(id => T.has(id) && B.has(id)));
    if (!same(common(mo, all), common(to, all))) return { ok: false, why: 'orden' };
  }
  const [first, second] = mMoved ? [mo, to] : [to, mo];
  const seq = first.filter(id => keep.has(id));
  for (const [i, id] of second.entries()) {
    if (!keep.has(id) || seq.includes(id)) continue;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) { const k = seq.indexOf(second[j]); if (k >= 0) { at = k + 1; break; } }
    seq.splice(at, 0, id);
  }
  for (const id of keep.keys()) if (!seq.includes(id)) seq.push(id);
  out.blocks = seq.map(id => keep.get(id));
  return { ok: true, row: out };
}

/* ---------------- Cambios pendientes de este dispositivo ---------------- */
// Las operaciones de la cola sobre filas (crear, cambiar, borrar), aplicadas encima de lo cargado: así lo creado o
// cambiado sin conexión no desaparece al recargar antes de que llegue a la nube.
// d: { decks, cards, folders, tags, types, pages } (listas); devuelve una copia con los cambios
const KEY = { decks: 'decks', cards: 'cards', folders: 'folders', tags: 'tags', note_types: 'types', pages: 'pages' };
export function applyRowOps(d, ops, uid) {
  const maps = {};
  const get = t => (maps[t] ||= new Map((d[KEY[t]] || []).map(r => [r.id, r])));
  for (const { op, args } of ops) {
    if (op === 'ins') { const m = get(args[0]); for (const r of args[1]) if (!m.has(r.id)) m.set(r.id, fillRow(args[0], r, uid, stamp(args[2]) || Date.now())); }
    else if (op === 'upd') { const m = get(args[0]), r = m.get(args[1]); if (r) m.set(r.id, { ...r, ...args[2] }); }
    else if (op === 'del') {
      get(args[0]).delete(args[1]);
      // Como en la base de datos: las preguntas de una lista borrada, también
      if (args[0] === 'decks') for (const c of [...get('cards').values()]) if (c.deck_id === args[1]) get('cards').delete(c.id);
    } else if (op === 'retype') { for (const [id, c] of get('cards')) if (c.type_id === args[0]) get('cards').set(id, { ...c, type_id: args[1] }); }
  }
  const out = { ...d };
  for (const [t, m] of Object.entries(maps)) out[KEY[t]] = [...m.values()];
  return out;
}

/* ---------------- Solo lo que ha cambiado ---------------- */
// snap: la copia completa de este dispositivo; ch: lo cambiado en la nube desde la última vez
// ({ decks, cards, …, progress, events, deletions: [{ tbl, row_id }], profile, settings, log }).
// Las filas cambiadas sustituyen a las de la copia y las borradas se quitan
const DELTA = { decks: 'decks', cards: 'cards', folders: 'folders', tags: 'tags', types: 'note_types', pages: 'pages', progress: 'progress', events: 'review_events' };
const idOf = (k, r) => (k === 'progress' ? r.card_id : r.id);
export function applyDelta(snap, ch) {
  const out = { ...snap };
  const gone = new Map();
  for (const x of ch.deletions || []) { if (!gone.has(x.tbl)) gone.set(x.tbl, new Set()); gone.get(x.tbl).add(String(x.row_id)); }
  for (const [k, tbl] of Object.entries(DELTA)) {
    const m = new Map((snap[k] || []).map(r => [idOf(k, r), r]));
    for (const r of ch[k] || []) m.set(idOf(k, r), r);
    for (const id of gone.get(tbl) || []) m.delete(id);
    out[k] = [...m.values()];
  }
  // Las preguntas de una lista borrada, y el progreso de una pregunta borrada, se van con ellas
  const decks = new Set(out.decks.map(r => r.id));
  out.cards = out.cards.filter(c => decks.has(c.deck_id));
  const cards = new Set(out.cards.map(r => r.id));
  out.progress = out.progress.filter(p => cards.has(p.card_id));
  out.events = out.events.sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  for (const k of ['profile', 'settings', 'log']) if (ch[k] !== undefined) out[k] = ch[k];
  return out;
}
// La marca de la nube más reciente de lo recibido (srv_at, que pone la base de datos): desde ahí se pide la próxima vez
export function latestStamp(d, prev = '') {
  let best = stamp(prev), iso = prev || '';
  for (const k of [...Object.keys(DELTA), 'deletions']) for (const r of d[k] || []) { const t = stamp(r.srv_at); if (t > best) { best = t; iso = r.srv_at; } }
  return iso;
}
