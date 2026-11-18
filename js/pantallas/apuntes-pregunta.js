// Flaski · apuntes: crear una pregunta con la tarjeta. Se ve tal como saldrá al estudiar y se edita tocándola; debajo,
// el tipo (Huecos · Básica · Opción múltiple · Doble sentido · Todos), lo que se añade (pista, nota, etiqueta…) y
// «Crear pregunta» («Crear y otra» y Ctrl+Intro). Lo demás (imagen, audio, todos los tipos) sigue en el editor completo
import * as api from '../api.js';
import { icon } from '../icons.js';
import { toHTML, toPlain } from '../inline.js';
import { sectionIds, pageTitle } from '../pages.js';
import { $, S, esc, toast, toastAction, fail, cardList } from '../comun.js';
import { getType, deckLang } from './estudio.js';
import { openSheet, closeSheet, cardForm, deckOptions, saveNote, tagPicker } from './editor.js';
import { saveSnapSoon } from './cuenta.js';
import { curPage, redrawBlocks } from './apuntes.js';

const TYPES = [['cloze', 'Huecos'], ['basic', 'Básica'], ['choice', 'Opción múltiple'], ['reverse', 'Doble sentido']];
// Lo que va delante y detrás de la tarjeta, por tipo
const FRONT = { basic: 'q', choice: 'q', reverse: 'a', cloze: 'x', vocab: 'w', typing: 'q' };
const BACK = { basic: 'a', choice: 'a', reverse: 'b', cloze: 'e', vocab: 't', typing: 'a' };
const NOTE = t => (t === 'cloze' ? 'e' : t === 'vocab' ? 'n' : 'n');
// Dibujos pequeños de cada tipo (64 × 44)
const PIC = {
  cloze: '<span class="qc-pic-l"></span><span class="qc-pic-gap"></span><span class="qc-pic-l s"></span>',
  basic: '<span class="qc-pic-l"></span><span class="qc-pic-l s"></span><span class="qc-pic-sep"></span><span class="qc-pic-l a"></span>',
  choice: '<span class="qc-pic-o on"></span><span class="qc-pic-o"></span><span class="qc-pic-o"></span>',
  reverse: '<span class="qc-pic-arrow">⇄</span>',
  all: '<span class="qc-pic-dots">⋯</span>',
};

/* ---------- Abrir ---------- */
// prefill: { typeId, fields } · source: { page_id, block_id } · card: la pregunta que se edita (con el lápiz)
export function questionSheet({ deckId, prefill = null, source = null, card = null } = {}) {
  // Los tipos que no caben en la tarjeta (imagen con recuadros, emparejar…), en el editor completo
  if (card && !FRONT[card.type_id]) return cardForm(card);
  if (prefill && !FRONT[prefill.typeId]) return cardForm(null, { deckId, prefill, source });
  const p = curPage();
  const model = card ? { typeId: card.type_id, fields: { ...(card.fields || {}) }, hint: card.hint || '', tags: [...(card.tags || [])], deckId: card.deck_id, cardId: card.id, noteId: card.note_id }
    : { typeId: prefill?.typeId || 'basic', fields: { ...(prefill?.fields || {}) }, hint: prefill?.hint || '', tags: [], deckId };
  const src = source || (card?.page_id ? { page_id: card.page_id, block_id: card.block_id } : null);
  S.qc = { ...model, source: src, n: 1, flipped: false, adds: new Set([model.hint && 'hint', model.fields[NOTE(model.typeId)] && 'note', model.tags.length && 'tags'].filter(Boolean)), edit: null };
  // «de: apartado»: el título del apartado donde está el bloque (o el del apunte)
  const blocks = p?.blocks || [];
  const i = blocks.findIndex(b => b.id === src?.block_id);
  const head = i >= 0 ? blocks.slice(0, i + 1).reverse().find(b => ['h1', 'h2', 'h3'].includes(b.type) && sectionIds(blocks, b.id).includes(src.block_id)) : null;
  S.qc.from = head ? toPlain(head.text) : p ? pageTitle(p) : '';
  drawQuestion();
}
function drawQuestion() {
  const q = S.qc, t = q.typeId, lang = deckLang(q.deckId);
  const chips = [...TYPES, ...(TYPES.some(([id]) => id === t) ? [] : [[t, getType(t)?.name || 'Otro']])];
  const addChip = (id, label) => `<button type="button" class="qc-add${q.adds.has(id) ? ' on' : ''}" data-qc-add="${id}" aria-pressed="${q.adds.has(id)}">${q.adds.has(id) ? icon('check', { size: 14 }) : '＋'} ${label}</button>`;
  openSheet(`<form id="qcForm" class="qc" novalidate>
    <h2 class="qc-title">${q.cardId ? 'Editar pregunta' : `Nueva pregunta${q.n > 1 ? ` · ${q.n}` : ''}`}</h2>
    ${q.from ? `<p class="qc-from">de: ${esc(q.from)}</p>` : ''}
    <div class="qc-card${q.flipped ? ' is-back' : ''}" id="qcCard">${cardHTML()}</div>
    <p class="qc-lab">Tipo</p>
    <div class="qc-types" role="group" aria-label="Tipo de pregunta">${chips.map(([id, name]) => `<button type="button" class="qc-type" data-set-type="${id}" aria-pressed="${id === t}"><span class="qc-pic" aria-hidden="true">${PIC[id] || PIC.basic}</span><span>${esc(name)}</span></button>`).join('')}
      <button type="button" class="qc-type" data-act="qc-all"><span class="qc-pic" aria-hidden="true">${PIC.all}</span><span>Todos</span></button></div>
    <p class="qc-lab">Añadir</p>
    <div class="qc-adds">${addChip('hint', 'Pista')}${addChip('note', 'Nota')}${addChip('tags', 'Etiqueta')}
      <button type="button" class="qc-add" data-act="qc-full">＋ Imagen</button><button type="button" class="qc-add" data-act="qc-full">＋ Audio</button>
      ${lang ? `${addChip('example', 'Ejemplo')}${addChip('pron', 'Pronunciación')}` : ''}</div>
    ${q.adds.has('tags') ? `<div class="qc-tags">${tagPicker(q.tags)}</div>` : ''}
    <div class="qc-foot ed-foot"><button type="submit" class="primary qc-make">${q.cardId ? 'Guardar' : 'Crear pregunta'}</button>
      ${q.cardId ? '' : '<button type="button" class="link qc-more" data-act="qc-more">Crear y otra</button>'}</div>
  </form>`, { full: true, side: S.view === 'page' });   // (como panel: el apunte sigue a la vista)
}
// La tarjeta: delante, la pregunta; con «Ver respuesta», la respuesta (y la nota). Cada campo se edita tocándolo
function cardHTML() {
  const html = cardSide();
  // Los campos de la otra cara (o los que no se ven) siguen ahí, para no perder lo escrito
  const shown = new Set([...html.matchAll(/data-qc-f="([^"]+)"/g)].map(m => m[1]));
  const rest = (getType(S.qc.typeId)?.fields || []).map(x => x.id).filter(id => !shown.has(id) && !(S.qc.typeId === 'choice' && ['a', 'w'].includes(id)));
  return html + rest.map(id => `<textarea id="fld-${id}" class="qc-hidden" data-qc-f="${id}" tabindex="-1" aria-hidden="true">${esc(S.qc.fields[id] || '')}</textarea>`).join('');
}
function cardSide() {
  const q = S.qc, t = q.typeId, f = q.fields;
  const deck = `<label class="qc-deck"><span class="sr">Lista</span><select id="qcDeck" aria-label="Lista donde va la pregunta">${deckOptions(q.deckId)}</select>${icon('chevron-down', { size: 14 })}</label>`;
  const field = (id, ph, big = false) => q.edit === id
    ? `<textarea id="fld-${id}" class="qc-in${big ? ' big' : ''}" data-qc-f="${id}" rows="2" placeholder="${esc(ph)}">${esc(f[id] || '')}</textarea>`
    : `<div class="qc-v${big ? ' big' : ''}${f[id] ? '' : ' is-ph'}" data-qc-edit="${id}" role="button" tabindex="0" aria-label="${esc(ph)}">${f[id] ? viewOf(id, f[id]) : esc(ph)}</div>
       <textarea id="fld-${id}" class="qc-hidden" data-qc-f="${id}" tabindex="-1" aria-hidden="true">${esc(f[id] || '')}</textarea>`;
  const fr = FRONT[t] || 'q', bk = BACK[t] || 'a';
  const front = t === 'cloze' ? 'Selecciona otra parte del apunte o escribe aquí la frase con {{huecos}}' : 'Selecciona otra parte del apunte o escribe aquí la pregunta';
  const hint = q.adds.has('hint') ? `<div class="qc-hint">${icon('lightbulb', { size: 14 })}${q.edit === 'hint' ? `<input id="qcHint" class="qc-in" data-qc-f="hint" value="${esc(q.hint)}" placeholder="Una pista (la ves si la pides)">` : `<span data-qc-edit="hint" role="button" tabindex="0">${esc(q.hint || 'Una pista (la ves si la pides)')}</span>`}</div>` : '';
  if (!q.flipped) {
    return `<div class="qc-top">${deck}<span class="qc-tap">Toca para editar</span></div>
      ${field(fr, front, true)}${hint}
      ${t === 'choice' ? choicesHTML() : ''}
      ${t === 'cloze' ? '' : '<button type="button" class="qc-flip" data-act="qc-flip">Ver respuesta</button>'}
      ${t === 'cloze' ? field('e', 'Algo más para la vuelta (opcional)') : ''}`;
  }
  return `<div class="qc-top">${deck}<span class="qc-tap">La respuesta</span></div>
    ${field(bk, 'La respuesta')}
    ${q.adds.has('note') && NOTE(t) !== bk ? field(NOTE(t), 'Una nota (la ves al dar la vuelta)') : ''}
    ${q.adds.has('example') ? field('e', 'Un ejemplo') : ''}${q.adds.has('pron') ? field('p', 'Cómo se pronuncia') : ''}
    <button type="button" class="qc-flip" data-act="qc-flip">Ver la pregunta</button>`;
}
// El texto con formato; un hueco {{…}}, como un hueco
function viewOf(id, v) {
  if (id === 'x') return toHTML(String(v)).replace(/\{\{(.+?)(?:::.+?)?\}\}/g, '<span class="qc-gap" aria-label="hueco">$1</span>');
  return toHTML(String(v));
}
// Opción múltiple: las opciones dentro de la tarjeta; el círculo de la correcta
function choicesHTML() {
  const f = S.qc.fields, wrong = f.w ? String(f.w).split('\n').map(s => s.trim()) : [];   // (una vacía recién añadida se queda)
  const opts = [f.a || '', ...wrong];
  return `<div class="qc-opts" role="radiogroup" aria-label="Opciones">${opts.map((o, i) => `<div class="qc-opt${i === 0 ? ' ok' : ''}">
      <button type="button" class="qc-dot" data-qc-right="${i}" role="radio" aria-checked="${i === 0}" aria-label="${i === 0 ? 'La correcta' : 'Marcar como la correcta'}">${i === 0 ? icon('check', { size: 13 }) : ''}</button>
      <input class="qc-oin" data-qc-opt="${i}" value="${esc(o)}" placeholder="${i === 0 ? 'La correcta' : 'Otra opción'}"></div>`).join('')}</div>
    <div class="qc-optbtns"><button type="button" class="link" data-act="qc-opt-add">＋ Otra opción</button><button type="button" class="link" data-act="qc-opt-note">Sacar del apunte</button></div>`;
}

/* ---------- Leer lo escrito ---------- */
function readQuestion() {
  const q = S.qc, form = $('#qcForm');
  if (!q || !form) return;
  form.querySelectorAll('[data-qc-f]').forEach(el => { if (el.dataset.qcF === 'hint') q.hint = el.value; else q.fields[el.dataset.qcF] = el.value; });
  const opts = [...form.querySelectorAll('[data-qc-opt]')].map(el => el.value.trim());
  if (opts.length) { q.fields.a = opts[0]; q.fields.w = opts.length > 1 ? opts.slice(1).map(o => o || ' ').join('\n') : ''; }
  const d = $('#qcDeck')?.value;
  if (d) q.deckId = d;
  if ($('#qcForm .qc-tags')) q.tags = [...document.querySelectorAll('#qcForm input[name="f-tag"]:checked')].map(i => i.value);
}
const redraw = (read = true) => { if (read) readQuestion(); const c = $('#qcCard'); if (c) { c.innerHTML = cardHTML(); c.classList.toggle('is-back', S.qc.flipped); } };

/* ---------- Lo que se toca ---------- */
export function qcAction(act, el) {
  const q = S.qc;
  if (!q) return;
  readQuestion();
  if (act === 'qc-flip') { q.flipped = !q.flipped; q.edit = null; return redraw(); }
  if (act === 'qc-all' || act === 'qc-full') {   // el editor completo, con lo escrito
    const { deckId, typeId, fields, hint, source } = q;
    S.qc = null;
    return cardForm(null, { deckId, prefill: { typeId, fields, hint }, source });
  }
  // (tras cambiarlo aquí, sin volver a leer la pantalla: se perdería lo nuevo)
  if (act === 'qc-opt-add') { q.fields.w = q.fields.w ? `${q.fields.w}\n ` : ' '; return redraw(false); }
  if (act === 'qc-opt-note') { const more = distractors(); if (!more.length) return toast('No hay más opciones en este apartado'); q.fields.w = [...String(q.fields.w || '').split('\n').filter(s => s.trim()), ...more].slice(0, 5).join('\n'); return redraw(false); }
  if (act === 'qc-more') return makeQuestion(true);
}
export function qcSetType(id) {
  const q = S.qc;
  readQuestion();
  const old = q.typeId, f = q.fields;
  if (old === id) return;
  // Lo escrito pasa al tipo nuevo: la pregunta y la respuesta (y el hueco, en su sitio)
  const front = f[FRONT[old]] || '', back = f[BACK[old]] || '';
  const plainQ = front.replace(/\{\{(.+?)(?:::.+?)?\}\}/g, '___');
  const gap = /\{\{(.+?)(?:::.+?)?\}\}/.exec(front)?.[1] || '';
  if (id === 'cloze') q.fields = { x: old === 'cloze' ? front : back && front.includes('___') ? front.replace('___', `{{${back}}}`) : front, e: '' };
  else if (id === 'reverse') q.fields = { a: plainQ, b: gap || back, n: f.n || '' };
  else q.fields = { q: plainQ, a: gap || back, n: f.n || '', ...(id === 'choice' ? { w: f.w || '' } : {}) };
  q.typeId = id;
  q.flipped = false;
  drawQuestion();
}
export function qcToggleAdd(id) {
  const q = S.qc;
  readQuestion();
  if (q.adds.has(id)) q.adds.delete(id); else q.adds.add(id);
  if (q.adds.has(id) && ['note', 'example', 'pron'].includes(id)) q.flipped = true;
  if (id === 'hint' && q.adds.has(id)) { q.flipped = false; q.edit = 'hint'; }
  drawQuestion();
  if (q.edit === 'hint') $('#qcHint')?.focus();
}
export function qcEdit(id) {
  readQuestion();
  S.qc.edit = id;
  redraw();
  const el = $(`#qcCard [data-qc-f="${id}"]`);
  if (el) { el.focus(); el.setSelectionRange?.(el.value.length, el.value.length); }
}
export function qcRight(i) {
  const q = S.qc;
  readQuestion();
  const opts = [q.fields.a || '', ...String(q.fields.w || '').split('\n')];
  [opts[0], opts[i]] = [opts[i], opts[0]];
  q.fields.a = opts[0];
  q.fields.w = opts.slice(1).join('\n');
  redraw(false);
}
// «Sacar del apunte»: respuestas incorrectas con lo destacado y los puntos del mismo apartado (sin IA)
function distractors() {
  const q = S.qc, p = curPage();
  if (!p || !q.source) return [];
  const blocks = p.blocks, i = blocks.findIndex(b => b.id === q.source.block_id);
  const head = blocks.slice(0, i + 1).reverse().find(b => ['h1', 'h2', 'h3'].includes(b.type));
  const ids = new Set(head ? sectionIds(blocks, head.id) : blocks.map(b => b.id));
  const right = toPlain(q.fields.a || '').trim().toLowerCase(), have = new Set(String(q.fields.w || '').split('\n').map(s => s.trim().toLowerCase()));
  const out = [];
  for (const b of blocks.filter(x => ids.has(x.id))) {
    for (const m of String(b.text).matchAll(/\*\*(.+?)\*\*/g)) out.push(toPlain(m[1]).trim());
    if (['li', 'ol'].includes(b.type)) out.push(toPlain(b.text).split(/[:.—–-]/)[0].trim());
  }
  return [...new Set(out)].filter(s => s && s.length < 60 && s.toLowerCase() !== right && !have.has(s.toLowerCase())).slice(0, 3);
}

/* ---------- Crear ---------- */
export async function makeQuestion(more = false) {
  const q = S.qc;
  if (!q) return;
  readQuestion();
  const type = getType(q.typeId);
  if (!q.deckId) return toast('Crea primero una lista');
  const fields = Object.fromEntries(type.fields.map(f => [f.id, String(q.fields[f.id] || '').trim()]));
  if (fields.w) fields.w = fields.w.split('\n').map(s => s.trim()).filter(Boolean).join('\n');   // sin opciones vacías
  let made;
  try {
    const siblings = q.cardId ? cardList().filter(c => c.note_id && c.note_id === q.noteId).map(c => c.id) : [];
    made = await saveNote({ type, fields, deckId: q.deckId, hint: q.adds.has('hint') ? q.hint.trim() : '', tags: q.tags, noteId: q.noteId || null, siblings: siblings.length ? siblings : q.cardId ? [q.cardId] : [], source: q.source });
  } catch (err) { return fail(err); }
  saveSnapSoon();
  if (curPage()) redrawBlocks();
  const undo = async () => { for (const c of made) { S.cards.delete(c.id); S.progress.delete(c.id); await api.deleteCard(c.id).catch(() => {}); } saveSnapSoon(); if (curPage()) redrawBlocks(); };
  if (q.cardId) { closeSheet(); return toast('Pregunta guardada'); }
  if (!more) { S.qc = null; closeSheet(); return toastAction('Pregunta creada', 'Deshacer', undo); }
  // «Crear y otra»: la tarjeta se vacía, con el mismo tipo y la misma lista
  toastAction('Pregunta creada', 'Deshacer', undo);
  Object.assign(q, { fields: {}, hint: '', n: q.n + 1, flipped: false, edit: FRONT[q.typeId] || 'q' });
  drawQuestion();
  $(`#qcCard [data-qc-f="${q.edit}"]`)?.focus();
}
document.addEventListener('submit', e => { if (e.target.id === 'qcForm') { e.preventDefault(); makeQuestion(false); } });
document.addEventListener('keydown', e => {
  if (!S.qc || !e.target.closest?.('#qcForm')) return;
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); makeQuestion(false); }
});
document.addEventListener('change', e => { if (e.target.id === 'qcDeck' && S.qc) { S.qc.deckId = e.target.value; } });
// Los toques dentro de la tarjeta se atienden aquí (antes que los del editor completo, que usan los mismos nombres)
document.addEventListener('click', e => {
  const form = e.target.closest?.('#qcForm');
  if (!form || !S.qc) return;
  const el = e.target.closest('button, [data-qc-edit]');
  if (!el || el.type === 'submit' || el.closest('.qc-tags')) return;
  e.stopPropagation();
  e.preventDefault();
  const d = el.dataset;
  if (d.setType) return qcSetType(d.setType);
  if (d.qcAdd) return qcToggleAdd(d.qcAdd);
  if (d.qcEdit) return qcEdit(d.qcEdit);
  if (d.qcRight) return qcRight(+d.qcRight);
  if (d.act) return qcAction(d.act, el);
}, true);
document.addEventListener('keydown', e => {
  const v = e.target.closest?.('#qcForm [data-qc-edit]');
  if (v && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); qcEdit(v.dataset.qcEdit); }
});
