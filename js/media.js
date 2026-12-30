// Imágenes de tarjetas y apuntes.
// En el texto, una imagen es «![pie](img:ID)». Los datos se guardan aparte:
//   - en este navegador (IndexedDB), siempre: así se ven sin conexión;
//   - en la nube (Supabase Storage, carpeta de cada cuenta), si hay cuenta. Las que se añaden sin
//     conexión quedan marcadas como pendientes y se suben al volver la red.
// Las funciones puras van arriba (sin navegador), para poder probarlas aparte.
import { MEDIA_DB } from './modo.js';

export const IMG_RE = /!\[([^\]\n]*)\]\(img:([\w-]{4,64})\)/g;
export const imgToken = (id, caption = '') => `![${String(caption).replace(/[\]\n]/g, ' ')}](img:${id})`;
export const hasImages = s => new RegExp(IMG_RE.source).test(String(s ?? ''));
export const stripImages = s => String(s ?? '').replace(IMG_RE, '').replace(/[ \t]{2,}/g, ' ').trim();
// Ids de imagen que aparecen en uno o varios textos
export function imageIds(...texts) {
  const out = new Set();
  for (const t of texts.flat(Infinity)) for (const m of String(t ?? '').matchAll(IMG_RE)) out.add(m[2]);
  return out;
}
// Ids de imagen de unas tarjetas (sus campos), unos apuntes (sus bloques) y unas carpetas (su icono «i:<id>»)
export function imageIdsOf({ cards = [], pages = [], folders = [] } = {}) {
  const out = new Set();
  for (const f of folders) { const m = /^i:([\w-]{4,14})$/.exec(f.icon || ''); if (m) out.add(m[1]); }
  for (const c of cards) for (const id of imageIds(c.front, c.back, c.note, c.hint, Object.values(c.fields || {}))) out.add(id);
  for (const p of pages) for (const b of p.blocks || []) { if (b.src) out.add(b.src); for (const id of imageIds(b.text)) out.add(id); }
  return out;
}
export function newImageId() {
  const a = new Uint8Array(9);
  (globalThis.crypto || { getRandomValues: x => x.map(() => Math.random() * 256 | 0) }).getRandomValues(a);
  return [...a].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 14);
}

/* ---------------- Guardado en el navegador ---------------- */
const DB = MEDIA_DB, STORE = 'img';   // en el modo de pruebas, otra base (ver modo.js)
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((ok, ko) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
  return dbp;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((ok, ko) => {
    const t = d.transaction(STORE, mode), req = fn(t.objectStore(STORE));
    t.oncomplete = () => ok(req?.result);
    // (Safari a veces falla sin decir por qué: error null)
    t.onerror = t.onabort = () => ko(t.error || req?.error || Object.assign(new Error('El navegador no ha podido guardar la imagen'), { name: 'IndexedDBError' }));
  });
}
// Safari (WebKit) no siempre deja guardar un Blob en IndexedDB: entonces se guardan sus bytes y su tipo
const fromRec = r => (r && !r.blob && r.bytes ? { ...r, blob: new Blob([r.bytes], { type: r.type || '' }) } : r);
const getRec = id => tx('readonly', s => s.get(id)).then(fromRec);
async function putRec(rec) {
  try { return await tx('readwrite', s => s.put(rec)); }
  catch (e) {
    if (!(rec.blob instanceof Blob)) throw e;
    const { blob, ...rest } = rec, bytes = await blob.arrayBuffer();
    try { return await tx('readwrite', s => s.put({ ...rest, bytes, type: blob.type })); } catch { throw e; }
  }
}
const allRecs = () => tx('readonly', s => s.getAll()).then(list => list.map(fromRec));

/* ---------------- Nube ---------------- */
// remote: { uid, upload(id, blob), download(id) → Blob|null } o null (sin cuenta)
let remote = null;
export function setRemote(r) { remote = r; if (r) flushUploads(); }

// Sube lo que se añadió sin conexión. Devuelve cuántas quedan pendientes.
let flushing = null;
// Solo las de la cuenta que está dentro: las que otra persona añadió sin conexión en este dispositivo esperan a que vuelva
// a entrar (las de antes de apuntar la cuenta, sin uid, se suben como siempre)
export function flushUploads() {
  const r = remote;
  if (!r) return Promise.resolve(0);
  if (flushing) return flushing;
  flushing = (async () => {
    let left = 0;
    try {
      for (const rec of await allRecs()) {
        if (!rec.pending || (rec.uid && rec.uid !== r.uid)) continue;
        if (remote !== r) break;   // se ha cerrado la sesión a medias
        try { await r.upload(rec.id, rec.blob); await putRec({ ...rec, pending: false }); }
        catch { left++; }
      }
    } catch {}
    return left;
  })().finally(() => { flushing = null; if (remote && remote !== r) flushUploads(); });
  return flushing;
}
if (typeof window !== 'undefined') window.addEventListener('online', () => flushUploads());

/* ---------------- Añadir y leer ---------------- */
const MAX = 1600;
// Reduce y comprime una imagen (archivo o blob) antes de guardarla
export async function compress(file) {
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') return file;   // vectoriales y animadas, tal cual
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const blob = t => new Promise(ok => c.toBlob(ok, t, t === 'image/webp' ? 0.82 : 0.85));
  const webp = await blob('image/webp');
  // Safari no sabe guardar en WebP (devuelve PNG): entonces JPEG
  const out = webp?.type === 'image/webp' ? webp : await blob('image/jpeg');
  return out && out.size < file.size ? out : file;
}

const urls = new Map();   // id → URL del blob ya cargado
// Guarda una imagen nueva y devuelve su id
export async function addImage(file) {
  if (!/^image\//.test(file?.type || '')) throw new Error('Ese archivo no es una imagen');
  const blob = await compress(file);
  if (blob.size > 8e6) throw new Error('La imagen es demasiado grande (máximo 8 MB)');
  const id = newImageId();
  await putRec({ id, blob, pending: !!remote, uid: remote?.uid });
  urls.set(id, URL.createObjectURL(blob));
  if (remote) flushUploads();
  return id;
}

// Guarda una imagen con un id ya elegido (al importar de Anki). No sube nada hasta flushUploads().
const EXT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif' };
export const imageType = name => EXT[String(name).split('.').pop().toLowerCase()] || '';
// Si el navegador no deja guardarla, no falla: se queda en memoria (se ve en esta sesión), con cuenta se sube
// directamente y se vuelve a intentar guardar más tarde. Una imagen nunca tumba lo demás (un tema, un mazo de Anki…)
export async function storeImage(id, bytes, type) {
  let blob = new Blob([bytes], { type });
  try { blob = await compress(blob); } catch {}   // si el navegador no sabe abrirla, tal cual
  try { await putRec({ id, blob, pending: !!remote, uid: remote?.uid }); }
  catch (e) {
    console.warn('No se ha podido guardar la imagen', id, e);
    if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob));
    if (remote) remote.upload(id, blob).catch(() => {});
    retryLater(id, blob);
  }
}
function retryLater(id, blob, n = 1) {
  if (n > 3) return;
  setTimeout(() => putRec({ id, blob, pending: false }).catch(() => retryLater(id, blob, n + 1)), 20000 * n);
}

// Borra todas las imágenes guardadas en este navegador (al borrar la cuenta)
export async function clearImages() {
  if (flushing) await flushing.catch(() => {});
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
  await tx('readwrite', s => s.clear()).catch(() => {});
}
// Borra una imagen que ya no usa nada: del navegador y, con cuenta, de la nube (si falla, queda allí sin más)
export async function deleteImage(id) {
  if (flushing) await flushing.catch(() => {});   // que no se suba después de borrarla
  if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
  await tx('readwrite', s => s.delete(id)).catch(() => {});
  if (remote?.remove) await remote.remove(id).catch(() => {});
}

const loading = new Map();
// URL para mostrar una imagen (o null si no se encuentra)
export function imageUrl(id) {
  if (urls.has(id)) return Promise.resolve(urls.get(id));
  if (loading.has(id)) return loading.get(id);
  const p = (async () => {
    let rec = await getRec(id).catch(() => null);
    if (!rec && remote) {
      const blob = await remote.download(id).catch(() => null);
      if (blob) { rec = { id, blob, pending: false }; putRec(rec).catch(() => {}); }
    }
    if (!rec) return null;
    const u = URL.createObjectURL(rec.blob);
    urls.set(id, u);
    return u;
  })().finally(() => loading.delete(id));
  loading.set(id, p);
  return p;
}

// Pone la imagen a cada <img data-img="ID"> que aún no la tenga
export function hydrate(root = document) {
  for (const el of root.querySelectorAll('img[data-img]:not([data-ready])')) {
    el.dataset.ready = '1';
    imageUrl(el.dataset.img).then(u => {
      if (u) el.src = u;
      else { el.classList.add('img-missing'); el.alt = 'Imagen no disponible'; }
    });
  }
}

/* ---------------- Dentro de archivos (copias y mazos compartidos) ---------------- */
const toDataURL = blob => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(r.error); r.readAsDataURL(blob); });
// { id: 'data:image/webp;base64,…' } de las imágenes que se encuentren
export async function exportImages(ids) {
  const out = {};
  for (const id of ids) {
    if (!(await imageUrl(id))) continue;
    const rec = await getRec(id).catch(() => null);
    if (rec) out[id] = await toDataURL(rec.blob);
  }
  return out;
}
// Guarda las imágenes que vienen en un archivo (con el mismo id: los textos que las citan no cambian)
export async function importImages(map) {
  let n = 0;
  for (const [id, data] of Object.entries(map || {})) {
    if (!/^[\w-]{4,64}$/.test(id) || !/^data:image\//.test(String(data))) continue;
    // Si ya estaba en este navegador, se vuelve a subir por si es de otra cuenta
    const have = await getRec(id).catch(() => null);
    const blob = have?.blob || await (await fetch(data)).blob();
    if (have && !remote) continue;
    await putRec({ id, blob, pending: !!remote });
    n++;
  }
  if (n && remote) await flushUploads();
  return n;
}

// El archivo de una imagen guardada (para exportar a Word, HTML, Markdown…), o null si no está
export async function imageBlob(id) {
  if (!(await imageUrl(id))) return null;
  const rec = await getRec(id).catch(() => null);
  return rec?.blob || null;
}
