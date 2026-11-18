// Flaski · apuntes: la barra azul sobre el teclado mientras escribes (el tipo del bloque, las herramientas de ese tipo,
// «＋ Pregunta» y «Hecho»), el cambio rápido manteniendo pulsado el tipo y la pista de la primera vez
import { icon } from '../icons.js';
import { $, S, esc } from '../comun.js';

// Los tipos de bloque, por grupos (el mismo orden y los mismos colores en «Convertir en», «Todos los bloques» y «/»)
export const GROUPS = [
  { id: 'write', name: 'Escribir' },
  { id: 'list', name: 'Listas' },
  { id: 'mark', name: 'Destacar' },
  { id: 'insert', name: 'Insertar' },
  { id: 'study', name: 'Para estudiar' },
];
// «this»: cómo se dice «Convertir … en» para cada tipo, con su género
export const KINDS = [
  { type: 'p', name: 'Texto', icon: 'pilcrow', group: 'write', this: 'este texto' },
  { type: 'h1', name: 'Título', icon: 'heading-1', group: 'write', this: 'este título' },
  { type: 'h2', name: 'Subtítulo', icon: 'heading-2', group: 'write', this: 'este subtítulo' },
  { type: 'h3', name: 'Título 3', icon: 'heading-3', group: 'write', this: 'este título' },
  { type: 'li', name: 'Lista', icon: 'list', group: 'list', this: 'esta lista' },
  { type: 'ol', name: 'Numerada', icon: 'list-ordered', group: 'list', this: 'esta lista numerada' },
  { type: 'todo', name: 'Casilla', icon: 'square-check', group: 'list', this: 'esta casilla' },
  { type: 'quote', name: 'Cita', icon: 'quote', group: 'mark', this: 'esta cita' },
  { type: 'callout', name: 'Destacado', icon: 'lightbulb', group: 'mark', this: 'este destacado' },
  { type: 'code', name: 'Código', icon: 'code', group: 'mark', this: 'este código' },
  { type: 'table', name: 'Tabla', icon: 'table', group: 'insert', this: 'esta tabla' },
  { type: 'img', name: 'Imagen', icon: 'image', group: 'insert', this: 'esta imagen' },
  { type: 'hr', name: 'Separador', icon: 'minus', group: 'insert', this: 'este separador' },
];
export const kindOf = type => KINDS.find(k => k.type === type) || KINDS[0];
// Un tipo con su icono en el cuadradito del color de su grupo
export const kindTile = (k, size = 18) => `<span class="bk-ic bk-${k.group}" aria-hidden="true">${icon(k.icon, { size })}</span>`;
// El cambio rápido (manteniendo pulsado el botón del tipo)
const QUICK = ['p', 'h1', 'h2', 'li', 'ol', 'todo'];
const QUICK_NAME = { h1: 'Título', h2: 'Subtítulo' };

// El bloque en el que se escribe (y su tipo); en una tabla, la celda está dentro del bloque
export function typingBlock() {
  const el = document.activeElement;
  const nb = el?.closest?.('#pgBlocks .nb');
  if (!nb || !(el.isContentEditable || el.matches('textarea, input'))) return null;
  const p = S.pages.get(S.pageId);
  return p?.blocks.find(b => b.id === nb.dataset.block) || null;
}

/* ---------- La barra ---------- */
function toolsFor(b) {
  if (['li', 'ol', 'todo'].includes(b.type)) return `
    <button type="button" class="kb-ib" data-act="kb-outdent" aria-label="Quitar sangría" ${b.indent ? '' : 'disabled'}>${icon('indent-decrease', { size: 20 })}</button>
    <button type="button" class="kb-ib" data-act="kb-indent" aria-label="Añadir sangría">${icon('indent-increase', { size: 20 })}</button>`;
  if (b.type === 'table') return `<button type="button" class="kb-tb" data-act="kb-row">＋ Fila</button><button type="button" class="kb-tb" data-act="kb-col">＋ Columna</button>`;
  if (b.type === 'code') return '<button type="button" class="kb-tb" data-act="kb-tab">Tab</button>';
  return '';
}
export function drawKbBar() {
  const bar = $('#kbBar');
  if (!bar) return;
  const b = typingBlock();
  if (!b) return;
  const k = kindOf(b.type), tools = toolsFor(b), open = !!S.convert;
  bar.innerHTML = `<button type="button" class="kb-type${tools ? ' is-icon' : ''}${open ? ' is-open' : ''}" data-act="kb-type" aria-haspopup="true" aria-expanded="${open}" aria-label="Tipo de bloque: ${esc(k.name)}. Toca para cambiarlo">
      ${icon(k.icon, { size: 18 })}${tools ? '' : `<span class="kb-tn">${esc(k.name)}</span>`}${icon(open ? 'chevron-up' : 'chevron-down', { size: 14 })}</button>
    <span class="kb-sep" aria-hidden="true"></span>${tools}
    <button type="button" class="kb-q" data-act="kb-card">＋ Pregunta</button>
    <span class="spacer"></span>
    <button type="button" class="kb-done" data-act="sel-done">Hecho</button>
    ${tipPending() ? `<div class="kb-tip" role="status"><span>Toca para cambiar el tipo de bloque</span><button type="button" data-act="kb-tip-ok">Entendido</button></div>` : ''}`;
  bar.dataset.type = b.type;
}

/* ---------- «Convertir en»: en el sitio del teclado (o en un desplegable, en el ordenador) ---------- */
// Las fichas no cambian nunca de sitio; la del tipo actual sale apagada
const CONVERT_TILES = ['p', 'h1', 'h2', 'li', 'ol', 'todo', 'quote', 'callout', 'code'];
export function convertHTML(type) {
  const k = kindOf(type);
  return `<p class="cv-h">Convertir ${esc(k.this)} en</p>
    <div class="cv-grid">${CONVERT_TILES.map(t => { const x = kindOf(t); return `<button type="button" class="cv-tile" data-convert="${t}" ${t === type ? 'disabled aria-current="true"' : ''}>${kindTile(x, 18)}<span>${esc(x.name)}</span></button>`; }).join('')}
      <button type="button" class="cv-tile" data-act="cv-all"><span class="bk-ic bk-more" aria-hidden="true">${icon('ellipsis', { size: 18 })}</span><span>Todos</span></button></div>
    <p class="cv-foot">Para negrita, cursiva o color, selecciona el texto</p>`;
}
// «Todos los bloques»: con buscador y por grupos. Los de «Para estudiar» y «Enlace» meten algo en el bloque
export const EXTRA = [
  { type: 'x-link', name: 'Enlace', icon: 'link', group: 'insert', keys: 'enlace apunte link' },
  { type: 'x-example', name: 'Ejemplo', icon: 'lightbulb', group: 'study', keys: 'ejemplo caso' },
  { type: 'x-vocab', name: 'Vocabulario', icon: 'table', group: 'study', keys: 'vocabulario palabras significado idioma' },
];
const KEYS = { p: 'texto parrafo', h1: 'titulo', h2: 'subtitulo apartado', h3: 'titulo 3 pequeno', li: 'lista vinetas puntos', ol: 'numerada numeros pasos', todo: 'casilla tarea check', quote: 'cita', callout: 'destacado nota aviso', code: 'codigo formula', table: 'tabla columnas filas', img: 'imagen foto', hr: 'separador linea' };
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function allBlocksHTML(type, q = '') {
  const f = fold(q).trim();
  const items = [...KINDS.map(k => ({ ...k, keys: KEYS[k.type] })), ...EXTRA].filter(k => !f || fold(`${k.name} ${k.keys}`).includes(f));
  const groups = GROUPS.map(g => ({ g, list: items.filter(k => k.group === g.id) })).filter(x => x.list.length);
  return groups.length ? groups.map(({ g, list }) => `<p class="ab-h">${esc(g.name)}</p><div class="ab-list">${list.map(k => `<button type="button" class="ab-row" data-convert="${k.type}" ${k.type === type ? 'disabled aria-current="true"' : ''}>${kindTile(k, 18)}<span>${esc(k.name)}</span></button>`).join('')}</div>`).join('')
    : '<p class="muted ab-none">Ningún bloque se llama así</p>';
}

/* ---------- La pista de la primera vez ---------- */
const TIP_KEY = 'flaski-pista-tipo';
const tipPending = () => { try { return !localStorage.getItem(TIP_KEY); } catch { return false; } };
export function tipDone() {
  try { localStorage.setItem(TIP_KEY, '1'); } catch { /* sin almacenamiento */ }
  $('#kbBar .kb-tip')?.remove();
}

/* ---------- Cambio rápido: mantener pulsado el tipo, deslizar y soltar ---------- */
let hold = null;
export function quickStart(e, onPick) {
  const btn = e.target.closest?.('#kbBar .kb-type');
  if (!btn) return false;
  const b = typingBlock();
  if (!b) return false;
  hold = { b, onPick, shown: false, pick: null, timer: setTimeout(() => showQuick(btn, b), 380) };
  return true;
}
function showQuick(btn, b) {
  if (!hold) return;
  hold.shown = true;
  let el = $('#kbQuick');
  if (!el) { el = document.createElement('div'); el.id = 'kbQuick'; el.className = 'kb-quick'; el.setAttribute('role', 'listbox'); el.setAttribute('aria-label', 'Cambio rápido de tipo'); document.body.appendChild(el); }
  el.innerHTML = QUICK.map(t => { const k = kindOf(t); return `<div class="kq-i${t === b.type ? ' is-cur' : ''}" role="option" data-quick="${t}">${kindTile(k, 16)}<span>${esc(QUICK_NAME[t] || k.name)}</span></div>`; }).join('');
  el.hidden = false;
  const r = btn.getBoundingClientRect();
  el.style.left = Math.max(8, r.left) + 'px';
  el.style.bottom = (innerHeight - r.top + 8) + 'px';
  navigator.vibrate?.(10);
}
export function quickMove(e) {
  if (!hold?.shown) return false;
  const it = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('#kbQuick [data-quick]');
  hold.pick = it?.dataset.quick || null;
  document.querySelectorAll('#kbQuick [data-quick]').forEach(x => x.classList.toggle('on', x === it));
  return true;
}
// Al soltar: si salió la lista, el tipo elegido (o nada); si no, fue un toque. Devuelve true si se ha encargado
export function quickEnd() {
  if (!hold) return false;
  clearTimeout(hold.timer);
  const h = hold;
  hold = null;
  const el = $('#kbQuick');
  if (el) el.hidden = true;
  if (!h.shown) return false;
  if (h.pick && h.pick !== h.b.type) h.onPick(h.b, h.pick);
  return true;
}
export const quickCancel = () => { if (hold) { clearTimeout(hold.timer); hold = null; } const el = $('#kbQuick'); if (el) el.hidden = true; };
