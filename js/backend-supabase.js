// Backend en la nube: guarda todo en Supabase (cuentas, mazos, progreso).
// Expone exactamente las mismas funciones que backend-local.js.
// La librería va incluida en la app (js/vendor) para que arranque sin conexión.
import { createClient } from './vendor/supabase.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { toRow, progressCols } from './rows.js';
import { createOutbox } from './outbox.js';
import { mergeSynced } from './prefs.js';
import { fillRow, mergeFields, mergePage, stamp } from './sync.js';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

/* ---------------- Sincronizar (versión 13 de schema.sql) ----------------
   Con ella, cada fila lleva la hora de la nube en que cambió (srv_at) y lo borrado deja rastro (deletions): al abrir
   se pide solo lo cambiado. Preguntas, carpetas y etiquetas llevan además updated_at (cuándo se editó), para que al
   juntar un cambio gane lo más reciente, y el progreso edited_at. Sin ella, todo funciona como antes. Se recuerda
   lo que se vio la última vez, para saberlo ya al arrancar sin conexión */
const CAP_KEY = 'flaski-sync-v13';
export const caps = { v13: (() => { try { return localStorage.getItem(CAP_KEY) === '1'; } catch { return false; } })() };
function setV13(on) { caps.v13 = on; try { if (on) localStorage.setItem(CAP_KEY, '1'); else localStorage.removeItem(CAP_KEY); } catch {} }
// Tablas cuyo cambio se junta con lo de la nube por fechas (los apuntes van aparte, bloque a bloque)
const STAMPED = t => ['decks', 'note_types'].includes(t) || (caps.v13 && ['cards', 'folders', 'tags'].includes(t));
const isMissingCol = e => !!e && (e.code === '42703' || e.code === 'PGRST204' || e.code === '42P01' || e.code === 'PGRST205');
// Para devolver la fila entera al cambiarla sin conexión: la app dice qué tiene (ver setLookup en cuenta.js)
let lookup = () => null;
export function setLookup(fn) { lookup = fn; }

function check({ data, error, status }) {
  if (error) { if (error.status == null) error.status = status; throw error; }
  return data;
}

/* ---------------- Sin conexión ---------------- */
// Lo que se hace al estudiar (respuestas, progreso, registro diario, ajustes) pasa por una cola que se
// guarda en el navegador: sin red no se pierde y se envía en cuanto vuelve. Cada cuenta tiene la suya.
const send = {
  // at: cuándo se respondió aquí. Con la versión 13, la nube se queda con lo más reciente aunque llegue antes
  // (estudiaste sin conexión en el móvil y después en el ordenador: vale lo del ordenador)
  saveProgress: async (uid, cardId, s, at) => {
    const row = toRow(uid, cardId, s);
    if (caps.v13 && at) {
      const { error } = await sb.rpc('save_progress', { p: { ...row, edited_at: new Date(at).toISOString() } });
      if (!error) return;
      if (!isMissingFn(error)) throw error;
    }
    return sb.from('progress').upsert(row).then(check);
  },
  // Filas: crear (con el id ya puesto aquí), cambiar campo a campo y borrar
  // ins(tabla, filas, cuándo, juntar): con juntar, las que ya estén se dejan (al reintentar un envío a medias)
  ins: async (table, rows, at, upsert) => {
    const out = [];
    for (const part of chunks(rows, 500)) {
      const q = upsert ? sb.from(table).upsert(part, { onConflict: 'id', ignoreDuplicates: true }) : sb.from(table).insert(part);
      out.push(...check(await q.select()));
    }
    return out;
  },
  // upd(tabla, id, cambio, lo que había, cuándo): si otro dispositivo cambió la fila entretanto, campo a campo
  // (ver mergeFields); lo que gana la nube se avisa a la app. null si la fila ya no existe
  upd: async (table, id, fields, old, at) => {
    if (!STAMPED(table)) return check(await sb.from(table).update(fields).eq('id', id).select()).at(0) || null;
    for (let i = 0; i < 4; i++) {
      const cur = check(await sb.from(table).select('*').eq('id', id).maybeSingle());
      if (!cur) return null;
      const { apply, lost } = mergeFields(cur, old, fields, at);
      if (lost.length) globalThis.dispatchEvent?.(new CustomEvent('flaski-sync-lost', { detail: { table, row: cur, fields: lost } }));
      if (!Object.keys(apply).length) return cur;
      const when = new Date(Math.max(stamp(at), stamp(cur.updated_at))).toISOString();
      const rows = check(await sb.from(table).update({ ...apply, updated_at: when }).eq('id', id).eq('updated_at', cur.updated_at).select());
      if (rows.length) return rows[0];
    }
    throw Object.assign(new Error('La fila cambia sin parar: se reintenta luego'), { status: 503 });
  },
  del: (table, id) => sb.from(table).delete().eq('id', id).then(check),
  retype: (oldTypeId, newTypeId) => sb.from('cards').update({ type_id: newTypeId }).eq('type_id', oldTypeId).then(check),
  clearMany: async (uid, cardIds) => {
    if (!cardIds) { check(await sb.from('progress').delete().eq('user_id', uid)); return; }
    for (let i = 0; i < cardIds.length; i += 200) check(await sb.from('progress').delete().eq('user_id', uid).in('card_id', cardIds.slice(i, i + 200)));
  },
  clearProgress: (uid, cardId) => sb.from('progress').delete().eq('user_id', uid).eq('card_id', cardId).then(check),
  addEvent: ev => sb.from('review_events').upsert(ev, { onConflict: 'id', ignoreDuplicates: true }).then(check),
  deleteEvent: id => sb.from('review_events').delete().eq('id', id).then(check),
  bumpLog: (uid, day, delta, localCount) => sendBump(uid, day, delta, localCount),
  // bases: las versiones de la nube sobre las que se editó (su updated_at). Si ahí ya hay otra, es que otro
  // dispositivo cambió el apunte. base: el contenido de la primera de esas versiones; con ella, lo de los dos se
  // junta bloque a bloque (ver mergePage) y la app recibe el resultado. Si los dos cambiaron lo mismo (o no hay
  // base), el suyo se queda y lo de aquí va a una copia. Sin bases, se guarda sin mirar
  savePage: async (page, bases, base) => {
    const row = { ...page, updated_at: page.updated_at || new Date().toISOString() };
    if (!Array.isArray(bases)) return sb.from('pages').upsert(row).then(check);
    const known = bases.filter(Boolean);
    if (known.length && check(await sb.from('pages').update(row).eq('id', row.id).in('updated_at', known).select('id')).length) return;
    let cur = check(await sb.from('pages').select('*').eq('id', row.id).maybeSingle());
    if (!cur) return sb.from('pages').upsert(row).then(check);   // aún no está en la nube (creado sin red)
    if (+new Date(cur.updated_at) === +new Date(row.updated_at)) return;   // ya había llegado (se perdió la respuesta)
    for (let i = 0; base && i < 3; i++) {
      const m = mergePage(base, row, cur);
      if (!m.ok) break;
      const merged = { ...m.row, updated_at: new Date(Math.max(Date.now(), stamp(cur.updated_at) + 1)).toISOString() };
      delete merged.srv_at;
      if (check(await sb.from('pages').update(merged).eq('id', row.id).eq('updated_at', cur.updated_at).select('id')).length) {
        globalThis.dispatchEvent?.(new CustomEvent('flaski-page-merged', { detail: { row: merged, sent: row } }));
        return;
      }
      cur = check(await sb.from('pages').select('*').eq('id', row.id).maybeSingle());
      if (!cur) return sb.from('pages').upsert(row).then(check);
    }
    const copy = { ...row, id: crypto.randomUUID(), title: `${row.title || 'Sin título'} (copia de este dispositivo)`.slice(0, 120), updated_at: new Date().toISOString() };
    check(await sb.from('pages').insert(copy));
    globalThis.dispatchEvent?.(new CustomEvent('flaski-page-conflict', { detail: { theirs: cur, copy } }));
  },
  // Borrar una imagen que ya no usa nada (p. ej. la anterior de una carpeta)
  removeImage: async (uid, id) => { const { error } = await sb.storage.from('media').remove([`${uid}/${id}`]); if (error) throw error; },
  // Las listas que se juntan por id (simulacros, días especiales, etapas) se unen con lo que ya hay en la
  // nube, para no perder lo creado en otro dispositivo
  // changed: las rutas que se cambiaron en este dispositivo (lo demás se queda como está en la nube)
  saveSettings: async (uid, new_per_day, prefs, changed) => {
    const row = { user_id: uid, new_per_day };
    if (prefs) {
      const cur = await sb.from('settings').select('prefs').eq('user_id', uid).maybeSingle().then(check);
      row.prefs = mergeSynced(cur?.prefs, prefs, changed);
    }
    return sb.from('settings').upsert(row).then(check);
  },
};
let box = null;
export const offline = {
  // Empieza a usar la cola de esta cuenta; onChange(n) avisa de cuántos cambios quedan por enviar
  start(uid, onChange) {
    // Sin sesión válida (caducada y aún sin red para renovarla) no se envía: Supabase aceptaría
    // algunos borrados sin hacer nada. Se reintenta más tarde.
    const run = async (op, args) => {
      const { data } = await sb.auth.getSession();
      if (data?.session?.user?.id !== uid) throw Object.assign(new Error('JWT: sin sesión'), { status: 401 });
      return send[op](...args);
    };
    box = createOutbox({ key: 'flaski-outbox:' + uid, run, onChange });
    boxUid = uid;
    onChange(box.size);
    return box.flush();
  },
  stop() { box = null; },
  flush() { return box ? box.flush() : Promise.resolve(true); },
  get pending() { return box ? box.size : 0; },
  // Cambios aún sin enviar, para aplicarlos encima de lo que se cargue (servidor o copia)
  pendingOps() { return box ? box.items : []; },
  clear() { box?.clear(); },
};
const queued = op => (...args) => (box ? box.push(op, ...args) : send[op](...args));
let boxUid = null;
// Por la cola, y si el servidor lo rechaza en el acto (no por la red), el error llega a quien lo pidió
const strict = (op, args) => (box ? box.send(op, args, { strict: true }) : send[op](...args));

/* ---------------- Filas por la cola ----------------
   Crear, cambiar y borrar listas, preguntas, carpetas, etiquetas, tipos y apuntes funciona también sin conexión:
   el id se pone aquí, la fila se devuelve al momento tal como quedará y el envío espera a que vuelva la red */
async function insertRows(table, rows, upsert = false) {
  const at = Date.now();
  const mine = rows.map(r => ({ id: r.id || crypto.randomUUID(), ...r }));
  const back = await strict('ins', [table, mine, at, upsert]);
  const got = new Map((back || []).map(r => [r.id, r]));
  return mine.map(r => got.get(r.id) || fillRow(table, r, r.owner || boxUid, at));
}
async function updateRow(table, id, fields) {
  const at = Date.now(), cur = lookup(table, id);
  const old = cur ? Object.fromEntries(Object.keys(fields).map(k => [k, cur[k]])) : null;
  const back = await strict('upd', [table, id, fields, old, at]);
  return back || { ...(cur || { id }), ...fields, ...(STAMPED(table) ? { updated_at: new Date(at).toISOString() } : {}) };
}
const deleteRow = (table, id) => strict('del', [table, id]);

// Supabase devuelve como máximo 1000 filas por consulta: pedimos por páginas.
async function fetchAll(build) {
  const out = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const rows = check(await build().range(from, from + size - 1));
    out.push(...rows);
    if (rows.length < size) return out;
  }
}

function chunks(arr, n) {
  const res = [];
  for (let i = 0; i < arr.length; i += n) res.push(arr.slice(i, i + n));
  return res;
}

/* ---------------- Cuenta ---------------- */
export const mode = 'cloud';

export const auth = {
  async session() {
    return check(await sb.auth.getSession()).session;
  },
  onChange(cb) {
    return sb.auth.onAuthStateChange((event, session) => cb(event, session));
  },
  async signUp(email, password, displayName) {
    return check(await sb.auth.signUp({
      email, password,
      options: { data: { display_name: displayName }, emailRedirectTo: location.origin + location.pathname },
    }));
  },
  async signIn(email, password) {
    return check(await sb.auth.signInWithPassword({ email, password }));
  },
  async signOut() {
    check(await sb.auth.signOut());
  },
  async sendReset(email) {
    check(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname }));
  },
  async updatePassword(password) {
    check(await sb.auth.updateUser({ password }));
  },
};

/* ---------------- Carga inicial ---------------- */
// retry: false para fallar en el acto si no hay red (la app tiene entonces una copia con la que abrir);
// si no, la librería reintenta las lecturas varias veces antes de rendirse.
export async function loadAll(uid, { retry = true } = {}) {
  const since = new Date(Date.now() - 372 * 864e5).toISOString().slice(0, 10);
  const yearAgo = new Date(Date.now() - 400 * 864e5).toISOString();
  const from = t => { const q = sb.from(t); return { select: (...a) => q.select(...a).retry(retry) }; };
  // Todo a la vez, también los apuntes y las comprobaciones de columnas: cada consulta en serie es otro viaje por la red
  const [profile, settings, decks, cards, progress, log, folders, tags, types, events, pagesRes, tagsCheck, fsrsCheck, v13Check] = await Promise.all([
    from('profiles').select('id, display_name').eq('id', uid).maybeSingle().then(check),
    from('settings').select('new_per_day, prefs').eq('user_id', uid).maybeSingle().then(check),
    fetchAll(() => from('decks').select('*').eq('owner', uid).order('created_at')),
    fetchAll(() => from('cards').select('*').eq('owner', uid).order('position')),
    fetchAll(() => from('progress').select('*').eq('user_id', uid)),
    fetchAll(() => from('review_log').select('day, count').eq('user_id', uid).gte('day', since)),
    fetchAll(() => from('folders').select('*').eq('owner', uid).order('position')),
    fetchAll(() => from('tags').select('*').eq('owner', uid).order('name')),
    fetchAll(() => from('note_types').select('*').eq('owner', uid).order('created_at')),
    fetchAll(() => from('review_events').select('id, card_id, deck_id, ts, grade, state, ivl, last_ivl, ease, ms').eq('user_id', uid).gte('ts', yearAgo).order('ts')),
    // Apuntes: si la tabla aún no existe (schema.sql sin ejecutar), la app funciona igual y lo avisa
    fetchAll(() => from('pages').select('*').eq('owner', uid).order('updated_at', { ascending: false })).then(rows => ({ rows }), e => {
      if (['42P01', 'PGRST205', 'PGRST200'].includes(e.code) || /pages/.test(e.message || '')) return { missing: true };
      throw e;
    }),
    // ¿Tiene ya la columna de etiquetas? (schema.sql de la versión 6). Si no, se guardan sin etiquetas.
    sb.from('pages').select('tags').limit(1).retry(retry),
    // ¿Tiene ya progress las columnas de FSRS (schema.sql, versión 9)? Si no, se guarda sin ellas
    sb.from('progress').select('stability').limit(1).retry(retry),
    // ¿Y la versión 13 (sincronizar)? Su última columna
    sb.from('progress').select('edited_at').limit(1).retry(retry),
  ]);
  setV13(!v13Check.error);
  const pagesMissing = !!pagesRes.missing, pages = pagesRes.rows || [];
  const tagsErr = tagsCheck.error, fsrsErr = fsrsCheck.error;
  const pageTagsMissing = !pagesMissing && !!tagsErr && (tagsErr.code === '42703' || /tags/.test(tagsErr.message || ''));
  progressCols.extra = !(fsrsErr && (fsrsErr.code === '42703' || /stability/.test(fsrsErr.message || '')));
  return { profile, settings, decks, cards, progress, log, folders, tags, types, events, pages, pagesMissing, pageTagsMissing };
}

// Solo lo que ha cambiado en la nube desde la marca cursor (srv_at; con un margen, por si algo se guardó a la vez),
// y lo borrado. Los ajustes, el perfil y el registro de días, enteros (son poca cosa). Ver applyDelta en sync.js
export async function loadChanges(uid, cursor) {
  const after = new Date(stamp(cursor) - 10 * 60e3).toISOString();
  const since = new Date(Date.now() - 372 * 864e5).toISOString().slice(0, 10);
  const mine = t => (['progress', 'review_events'].includes(t) ? 'user_id' : 'owner');
  const changed = t => fetchAll(() => sb.from(t).select('*').eq(mine(t), uid).gt('srv_at', after).order('srv_at'));
  const [profile, settings, log, decks, cards, progress, folders, tags, types, events, pages, deletions] = await Promise.all([
    sb.from('profiles').select('id, display_name').eq('id', uid).maybeSingle().then(check),
    sb.from('settings').select('new_per_day, prefs').eq('user_id', uid).maybeSingle().then(check),
    fetchAll(() => sb.from('review_log').select('day, count').eq('user_id', uid).gte('day', since)),
    ...['decks', 'cards', 'progress', 'folders', 'tags', 'note_types', 'review_events', 'pages'].map(changed),
    fetchAll(() => sb.from('deletions').select('tbl, row_id, srv_at').eq('owner', uid).gt('srv_at', after).order('srv_at')),
  ]).catch(e => { if (isMissingCol(e)) setV13(false); throw e; });
  return { profile, settings, log, decks, cards, progress, folders, tags, types, events, pages, deletions };
}

/* ---------------- Perfil y ajustes ---------------- */
export async function saveProfile(uid, display_name) {
  check(await sb.from('profiles').update({ display_name }).eq('id', uid));
}
export const saveSettings = queued('saveSettings');

/* ---------------- Progreso ---------------- */
export const saveProgress = (uid, cardId, st) => (box ? box.push('saveProgress', uid, cardId, st, Date.now()) : send.saveProgress(uid, cardId, st, Date.now()));
export const clearProgress = queued('clearProgress');
export async function clearManyProgress(uid, cardIds) { await strict('clearMany', [uid, cardIds || null]); }
export function dumpLocal() { return null; }
export async function restoreLocal() { throw new Error('Solo disponible en modo local'); }
// Suma delta (+1 al responder, −1 al deshacer) al contador del día en el servidor y devuelve el total.
// Si la función SQL aún no está creada (schema.sql sin ejecutar), escribe como antes sin bajar nunca
// lo que haya: al sumar toma el máximo, para no borrar repasos de otro dispositivo.
export const bumpLog = queued('bumpLog');
async function sendBump(uid, day, delta, localCount) {
  const { data, error } = await sb.rpc('bump_review_log', { p_day: day, p_delta: delta });
  if (!error) return data;
  if (error.code !== 'PGRST202' && error.code !== '42883') throw error;
  if (delta > 0) { await mergeLog(uid, [{ day, count: localCount }]); return null; }
  await saveLog(uid, day, localCount);
  return null;
}
export async function saveLog(uid, day, count) {
  if (count > 0) check(await sb.from('review_log').upsert({ user_id: uid, day, count }));
  else check(await sb.from('review_log').delete().eq('user_id', uid).eq('day', day));
}

/* ---------------- Mazos ---------------- */
export async function createDeck(fields) { return (await insertRows('decks', [fields]))[0]; }
export const updateDeck = (id, fields) => updateRow('decks', id, fields);
export async function deleteDeck(id) { await deleteRow('decks', id); }

/* ---------------- Tarjetas ---------------- */
// (si un envío se corta a medias, al reintentarlo las que ya llegaron se dejan como están)
export const createCards = rows => insertRows('cards', rows, true);
export const updateCard = (id, fields) => updateRow('cards', id, fields);
// Pasa todas tus tarjetas de un tipo a otro (al retirar las copias de tipos por idioma)
export async function retypeCards(oldTypeId, newTypeId) { await strict('retype', [oldTypeId, newTypeId]); }
export async function deleteCard(id) { await deleteRow('cards', id); }

/* ---------------- Mazos públicos ---------------- */
export async function publicDecks() {
  const decks = check(await sb.from('decks')
    .select('id, name, description, owner, created_at, cards(count)')
    .eq('is_public', true)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(200));
  const owners = [...new Set(decks.map(d => d.owner))];
  const names = owners.length
    ? check(await sb.from('profiles').select('id, display_name').in('id', owners))
    : [];
  const byId = new Map(names.map(p => [p.id, p.display_name]));
  return decks.map(d => ({
    ...d,
    count: d.cards?.[0]?.count ?? 0,
    author: byId.get(d.owner) || 'Alguien',
  }));
}
export async function getPublicDeck(id) {
  const deck = check(await sb.from('decks').select('id, name, description, owner, is_public, types, options').eq('id', id).maybeSingle());
  if (!deck) return null;
  const cards = await fetchAll(() => sb.from('cards').select('front, back, note, position, note_id, type_id, template, fields, hint').eq('deck_id', id).order('position'));
  const prof = check(await sb.from('profiles').select('display_name').eq('id', deck.owner).maybeSingle());
  return { ...deck, cards, author: prof?.display_name || 'Alguien' };
}

/* ---------------- Carpetas ---------------- */
export async function createFolder(fields) { return (await insertRows('folders', [fields]))[0]; }
export const updateFolder = (id, fields) => updateRow('folders', id, fields);
export async function deleteFolder(id) { await deleteRow('folders', id); }

/* ---------------- Etiquetas ---------------- */
export async function createTag(fields) { return (await insertRows('tags', [fields]))[0]; }
export const updateTag = (id, fields) => updateRow('tags', id, fields);
export async function deleteTag(id) { await deleteRow('tags', id); }

/* ---------------- Tipos de tarjeta ---------------- */
export async function createType(fields) { return (await insertRows('note_types', [fields]))[0]; }
export const updateType = (id, fields) => updateRow('note_types', id, fields);
export async function deleteType(id) { await deleteRow('note_types', id); }

/* ---------------- Historial de respuestas ---------------- */
export const addEvent = queued('addEvent');
// Restaurar copias: en bloque. Las respuestas que ya existan (mismo id) se dejan como están.
export async function saveProgressMany(rows) {
  for (const part of chunks(rows, 500)) check(await sb.from('progress').upsert(part));
}
export async function addEvents(rows) {
  for (const part of chunks(rows, 500)) check(await sb.from('review_events').upsert(part, { onConflict: 'id', ignoreDuplicates: true }));
}
// Registro diario: fusiona tomando el máximo de cada día; nunca baja un contador ya guardado
export async function mergeLog(uid, rows) {
  const want = new Map();
  for (const r of rows || []) if (r?.day && r.count > 0) want.set(r.day, Math.max(want.get(r.day) || 0, r.count));
  const out = [];
  for (const days of chunks([...want.keys()], 200)) {
    const have = new Map(check(await sb.from('review_log').select('day, count').eq('user_id', uid).in('day', days)).map(r => [r.day, r.count]));
    for (const day of days) if (want.get(day) > (have.get(day) || 0)) out.push({ user_id: uid, day, count: want.get(day) });
  }
  for (const part of chunks(out, 500)) check(await sb.from('review_log').upsert(part));
  return out;
}
export const deleteEvent = queued('deleteEvent');

/* ---------------- Amigos ---------------- */
// Todo pasa por funciones de supabase/schema.sql: de los demás solo llegan números ya calculados.
const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) throw error; return data; };
// ¿Falta ejecutar schema.sql (versión 8)?
export const isMissingFn = e => ['PGRST202', '42883', 'PGRST205', '42P01'].includes(e?.code);
export const social = {
  me: async () => (await rpc('my_social'))?.[0] || null,              // { code, share }
  setShare: share => rpc('set_share', { p_share: share }),
  request: code => rpc('request_friend', { p_code: code }),            // 'sent' | 'accepted' | 'already' | 'pending' | 'self' | 'not_found' | 'blocked'
  respond: (id, accept) => rpc('respond_friend', { p_id: id, p_accept: accept }),
  remove: other => rpc('remove_friend', { p_other: other }),
  block: other => rpc('block_friend', { p_other: other }),
  unblock: other => rpc('unblock_friend', { p_other: other }),
  requests: () => rpc('friend_requests'),                              // [{ id, other, name, dir, created_at }]
  summary: today => rpc('friend_summary', { p_today: today }),         // [{ id, name, since, shared, streak, today, week, langs }]
  cheer: (to, kind = 'clap') => rpc('send_cheer', { p_to: to, p_kind: kind }),
  cheers: () => rpc('my_cheers'),                                      // [{ id, name, kind, created_at }]
  recent: () => rpc('recent_cheers'),                                  // los de 7 días, también los ya vistos
  seen: async ids => { if (ids.length) check(await sb.from('cheers').update({ seen: true }).in('id', ids)); },
  isMissingFn,
};

/* ---------------- Imágenes ---------------- */
// Almacén privado «media»: cada cuenta en su carpeta (uid/id). Ver supabase/schema.sql.
export function imageStore(uid) {
  const bucket = () => sb.storage.from('media');
  return {
    uid,
    async upload(id, blob) {
      const { error } = await bucket().upload(`${uid}/${id}`, blob, { upsert: true, contentType: blob.type || 'image/webp', cacheControl: '31536000' });
      if (error) throw error;
    },
    async download(id) {
      const { data, error } = await bucket().download(`${uid}/${id}`);
      if (error) throw error;
      return data;
    },
    // Por la cola de envíos: sin conexión queda pendiente y se borra al volver la red
    remove: id => removeImage(uid, id),
  };
}

/* ---------------- Apuntes ---------------- */
// Se guarda la página entera por la cola: escribir apuntes sin conexión no pierde nada
export const savePage = queued('savePage');
const removeImage = queued('removeImage');
// Crear (con conexión, un id repetido falla en el acto: al restaurar copias hay que saberlo)
export async function createPage(fields) { return (await insertRows('pages', [fields]))[0]; }
export async function deletePage(id) { await deleteRow('pages', id); }
// Papelera: marca (o desmarca con null) un apunte como borrado; fields: dónde vuelve, su título…
export async function trashPage(id, when, fields = {}) { await updateRow('pages', id, { deleted_at: when, ...fields }); }

/* ---------------- Borrar la cuenta ---------------- */
// Primero las imágenes (desde la base de datos no se pueden borrar), luego todo lo demás con delete_my_account
export async function removeAllImages(uid) {
  const bucket = sb.storage.from('media');
  for (;;) {
    const { data, error } = await bucket.list(uid, { limit: 100 });
    if (error) throw error;
    const names = (data || []).filter(x => x.name && x.id !== null).map(x => `${uid}/${x.name}`);
    if (!names.length) return;
    const { error: e2 } = await bucket.remove(names);
    if (e2) throw e2;
  }
}
export async function deleteAccount() {
  const { error } = await sb.rpc('delete_my_account');
  if (error) throw error;
  box?.clear();
  await sb.auth.signOut({ scope: 'local' }).catch(() => {});
}

/* ---------------- Recordatorio diario (Web Push) ----------------
   Una fila por dispositivo suscrito, con la hora a la que avisar (ver js/push.js). */
export const push = {
  save: async row => check(await sb.from('push_subs').upsert(row, { onConflict: 'endpoint' })),
  remove: async endpoint => check(await sb.from('push_subs').delete().eq('endpoint', endpoint)),
};
