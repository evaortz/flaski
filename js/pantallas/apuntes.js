// Flaski · apuntes: lista, editor por bloques y sugerencias de tarjetas (sale de app.js)
import * as api from '../api.js';
import { icon } from '../icons.js';
import { folderPath, iconText } from '../org.js';
import { readPdf, pdfToBlocks } from '../pdf.js';
import { storeImage, imageType, newImageId, flushUploads, imageBlob } from '../media.js';
import { toHTML, toLiveHTML, toPlain, toggleMark, marksAt, parse, nodesOf, COLORS as TEXT_COLORS, COLOR_LABEL } from '../inline.js';
import { makeLive, liveSet, selOffsets, textOffset } from '../liveedit.js';
import { htmlToBlocks } from '../paste.js';
import { writeZip, safeName, pageImageIds, markdownWithImages, pageToHTML, pageToDocx, docxToHTML, csvToBlocks, markdownToPage, plainTextToPage, boldLabels, titleFromFile, markdownImageRefs } from '../notesio.js';
import { readZip } from '../zip.js';
import { BLOCK_MENU, NO_TEXT, olNumbers, newBlock, blockId, hiddenIds, unitOf, moveBlocks, canIndent, INDENTABLE, MAX_INDENT, findAll, backlinks, renameLinks, sameTitle, imageBlock, textToBlocks, splitBlock, mergeBlocks, clozeFrom, pageTitle, parseTable, isTableText, tableToMarkdown, cardsStatus, sectionIds, STATUS, pageToMarkdown, pageContent } from '../pages.js';
import { mergePage, same } from '../sync.js';
import { searchEmoji, recentEmoji, useEmoji, STUDY_EMOJI } from '../emoji-picker.js';
import { $, main, S, esc, imgHTML, fmt, plain, cardList, toast, toastAction, fail, tagChips, algo } from '../comun.js';
import { saveSnapSoon } from './cuenta.js';
import { deckLang, todayQueue, getType } from './estudio.js';
import { hasMap, mapOn, mapSeg, mapHTML } from './mapa.js';
import { qsBodyHTML, qsCreate, qsSkip, qsHide, qsFollow, rvOn, readOn, drawReview, modeSeg, reviewIntro } from './apuntes-repaso.js';
import { plural, statusChip, download } from './mazos.js';
import { fmtWhen } from '../srs.js';
import { seg } from './perfil.js';
import { openSheet, closeSheet, folderSelect, deckOptions, cardForm, autoGrow, pickImage, saveImage, imageIntoField, imageFile, occSetImage, saveNote } from './editor.js';
import { go } from '../app.js';

import { TBL_EMPTY, placeTblHandles, tblAlign, editTable, commitTable, tablePaste, tableAction } from './apuntes-tablas.js';
import { endSugReview } from './apuntes-revisar.js';
import { questionSheet } from './apuntes-pregunta.js';
import { drawKbBar, typingBlock, quickStart, quickMove, quickEnd, quickCancel, convertHTML, allBlocksHTML, kindOf, kindTile, KINDS, GROUPS } from './apuntes-barra.js';
import { suggestFor, openSuggestions, scheduleSugMarks } from './sugerencias.js';
import { sentences, plainText } from '../suggest.js';
import { canRead } from './ja-leer.js';

/* ===================== apuntes ===================== */
// Tarjetas vinculadas a cada bloque de una página: block_id → [tarjetas]
export function pageCards(pageId) {
  const m = new Map();
  for (const c of S.cards.values()) if (c.page_id === pageId) { const k = c.block_id || ''; if (!m.has(k)) m.set(k, []); m.get(k).push(c); }
  return m;
}
// Fila para guardar. Las etiquetas solo si la base de datos ya tiene esa columna (si no, se perdería el guardado)
export const pageRow = p => ({ id: p.id, owner: S.uid, title: p.title || '', icon: p.icon || '', deck_id: p.deck_id || null, folder_id: p.folder_id || null, blocks: p.blocks,
  ...(S.pageTagsMissing ? {} : { tags: p.tags || [] }) });
// Guardar un apunte sobre la versión de la nube que se tiene (synced_at): si otro dispositivo lo cambió entretanto,
// lo de aquí va a una copia (ver savePage en backend-supabase.js y el aviso de abajo)
// base: el contenido de esa versión, para juntar bloque a bloque si otro dispositivo lo cambió
export function sendPage(p) {
  const row = { ...pageRow(p), updated_at: p.updated_at || new Date().toISOString() };
  const bases = p.synced_at === undefined ? undefined : [p.synced_at];
  const base = p.base;
  p.synced_at = row.updated_at;
  p.base = pageContent(row);
  return api.savePage(row, bases, base);
}
// Otro dispositivo cambió el apunte y se ha juntado bloque a bloque: lo de la nube (row) encima de lo de aquí. Lo
// escrito aquí después del envío (sent) se mantiene: se junta otra vez con lo recibido
addEventListener('flaski-page-merged', e => {
  const { row, sent } = e.detail || {};
  const p = row?.id && S.pages.get(row.id);
  if (!p) return;
  const m = mergePage(pageContent(sent), pageContent(p), pageContent(row));
  Object.assign(p, m.ok ? m.row : pageContent(row), { updated_at: row.updated_at, synced_at: row.updated_at, base: pageContent(row) });
  if (m.ok && !same(pageContent(p), pageContent(row))) savePageSoon(p);   // lo escrito después del envío
  if (S.view === 'page' && S.pageId === p.id && !document.querySelector('[data-block-input]')) renderPage();
  else if (['notes', 'library'].includes(S.view)) go(S.view, {});
});
addEventListener('flaski-page-conflict', e => {
  const { theirs, copy } = e.detail || {};
  if (!theirs?.id || !copy?.id) return;
  const mine = S.pages.get(theirs.id), blocks = b => (Array.isArray(b) ? b : []);
  // La copia, con lo último de aquí (lo que aún esperaba para guardarse va a ella)
  const c = { ...copy, blocks: blocks(mine?.blocks ?? copy.blocks), synced_at: copy.updated_at, base: pageContent(copy) };
  S.pages.set(c.id, c);
  if (pageTimers.has(theirs.id)) { clearTimeout(pageTimers.get(theirs.id)); pageTimers.delete(theirs.id); sendPage(c).catch(() => {}); }
  S.pages.set(theirs.id, { ...theirs, blocks: blocks(theirs.blocks), synced_at: theirs.updated_at, base: pageContent(theirs) });
  if (['page', 'notes', 'library'].includes(S.view)) go(S.view, {});
  toastAction('Este apunte cambió en otro dispositivo. Lo de aquí está en una copia', 'Ver la copia', () => go('page', { pageId: c.id }), { ms: 10000 });
});
const pageTimers = new Map();
// Guarda una página poco después del último cambio (se escribe mucho seguido)
export function savePageSoon(p, wait = 700) {
  if (p.id === S.pageId) histRecord();
  p.updated_at = new Date().toISOString();
  savedState('saving');
  clearTimeout(pageTimers.get(p.id));
  pageTimers.set(p.id, setTimeout(() => {
    pageTimers.delete(p.id);
    sendPage(p).then(() => savedState('saved')).catch(e => { savedState('error'); fail(e); });
    saveSnapSoon();
  }, wait));
}
// «Guardando…» / «Guardado» junto al título del apunte
function savedState(state) {
  const el = $('#pgSaved');
  if (!el) return;
  el.dataset.state = state;
  el.textContent = state === 'saving' ? 'Guardando…' : state === 'error' ? 'No se ha guardado' : 'Guardado';
}
function flushPages() {
  for (const [id, t] of pageTimers) { clearTimeout(t); pageTimers.delete(id); const p = S.pages.get(id); if (p) sendPage(p).catch(() => {}); }
}
export const pagesPending = () => pageTimers.size > 0;
addEventListener('pagehide', flushPages);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushPages(); });

// Ruta de los apuntes: Biblioteca / Idiomas / Turco (/ título del apunte, si se está dentro de uno)
export function noteCrumbs(folderId, current = null) {
  const path = folderId && S.folders.has(folderId) ? folderPath(S.folders, folderId) : [];
  const btn = (id, label) => `<button class="crumb" data-nfolder="${id}">${label}</button>`;
  const parts = [btn('', 'Biblioteca'), ...path.map((f, i) => (i === path.length - 1 && !current
    ? `<span class="crumb crumb-cur">${esc(iconText(f.icon) ? iconText(f.icon) + ' ' : '')}${esc(f.name)}</span>`
    : btn(f.id, `${esc(iconText(f.icon) ? iconText(f.icon) + ' ' : '')}${esc(f.name)}`)))];
  if (current) parts.push(`<span class="crumb crumb-cur">${esc(current)}</span>`);
  return `<nav class="crumbs" aria-label="Ruta">${parts.join('<span class="sep" aria-hidden="true">/</span>')}</nav>`;
}
export const pageFolder = p => (p.folder_id && S.folders.has(p.folder_id) ? p.folder_id : null);

const BLOCK_PH = 'Escribe algo… («# » título, «- » viñetas)';
// Una tabla en Markdown → <table>; si está a medio escribir, se ve el texto tal cual
function tableHTML(text) {
  const t = parseTable(text);
  if (!t) return `<pre class="nb-raw">${esc(text)}</pre>`;
  const td = (tag, c, i) => `<${tag}${t.align[i] ? ` style="text-align:${t.align[i]}"` : ''}>${fmt(c)}</${tag}>`;
  return `<div class="nb-tablewrap"><table class="nb-tbl"><thead><tr>${t.head.map((c, i) => td('th', c, i)).join('')}</tr></thead>
    <tbody>${t.rows.map(r => `<tr>${r.map((c, i) => td('td', c, i)).join('')}</tr>`).join('')}</tbody></table></div>`;
}
// Cómo llevas un grupo de tarjetas: 'ok' | 'due' | 'weak' | 'new' (null si no hay)
const statusOf = cards => cardsStatus(cards.map(c => S.progress.get(c.id) || null));
const statusLabel = st => STATUS.find(s => s.id === st)?.label || '';
// Tarjetas que tocan ahora en un ámbito (repasos + nuevas que caben hoy)
// Lo que saldría al estudiar el apunte o el apartado (todo lo nuevo, sin el límite del día; como la tanda)
const pendingIn = scope => todayQueue(scope).ids.length;
// Texto de ayuda de un bloque vacío, según su tipo
const PH = { p: BLOCK_PH, h1: 'Título', h2: 'Subtítulo', h3: 'Título pequeño', li: 'Viñetas', ol: 'Numeración', todo: 'Por hacer',
  quote: 'Cita', callout: 'Escribe algo que quieras destacar', code: 'Código', table: BLOCK_PH, img: 'Pie de foto (opcional)' };
export const CALLOUT_ICONS = ['💡', '⚠️', '📌', '✅', '❗', '📝', '🔑', '🧠'];
const delBtn = (id, what) => `<button type="button" class="iconbtn nb-del" data-del-block="${id}" aria-label="Quitar ${what}" title="Quitar ${what}">${icon('trash-2', { size: 15 })}</button>`;
// Lo que hace falta saber de toda la página para pintar un bloque: los ocultos (plegados) y los números de las listas
const blockCtx = (p = curPage()) => ({ hidden: hiddenIds(p?.blocks || []), nums: olNumbers(p?.blocks || []) });
const blocksHTML = (p, cards = pageCards(p.id)) => { const ctx = blockCtx(p); return p.blocks.map(b => blockHTML(b, cards.get(b.id), ctx)).join(''); };
// El asa de cada bloque: arrastrar para moverlo, clic para sus opciones
const gripBtn = id => `<button type="button" class="nb-grip" data-grip="${id}" tabindex="-1" aria-label="Mover o más opciones" title="Arrastra para mover · clic para más opciones">${icon('grip-vertical', { size: 16 })}</button>`;
// «● N»: las preguntas de un bloque (en un título, las de su apartado); el punto, del color del peor estado
const cardsPill = (id, cards, sec) => {
  const st = statusOf(cards), n = cards.length, what = sec ? 'de este apartado' : 'de esta parte';
  return `<button type="button" class="nb-cards st-${st}" data-block-cards="${id}"${sec ? ' data-sec="1"' : ''} title="${esc(statusLabel(st))} · ${plural(n, 'pregunta', 'preguntas')} ${what}" aria-label="${plural(n, 'pregunta', 'preguntas')} ${what}: ${esc(statusLabel(st).toLowerCase())}"><i aria-hidden="true"></i>${n}</button>`;
};
export function blockHTML(b, cards = [], ctx = blockCtx()) {
  const cls = `${ctx.hidden.has(b.id) ? ' is-folded' : ''}${S.bsel?.ids.has(b.id) ? ' is-sel' : ''}${S.edit?.open && S.edit.side && S.edit.source?.block_id === b.id ? ' is-src' : ''}`;
  // En el margen, el estado de las preguntas de su apartado
  const bar = '';
  // Imagen: la imagen y debajo su pie (que se edita como un bloque de texto)
  if (b.type === 'img') {
    return `<figure class="nb nb-img${cls}" data-block="${b.id}">${bar}${gripBtn(b.id)}${imgHTML(b.src, esc(b.text))}${delBtn(b.id, 'la imagen')}
      <figcaption class="nb-text md" data-edit-block="${b.id}" data-ph="${PH.img}">${toLiveHTML(b.text)}</figcaption></figure>`;
  }
  if (b.type === 'hr') return `<div class="nb nb-hr${cls}" data-block="${b.id}">${bar}${gripBtn(b.id)}<hr>${delBtn(b.id, 'el separador')}</div>`;
  // El texto se pinta igual que en el editor (con las marcas ocultas): al tocarlo, el cursor cae donde se ha tocado
  // Una línea «a >> b» que ya es pregunta se ve como «a → b»
  const qsb = qsBodyHTML(b, cards);
  const md = !qsb && !['table', 'code'].includes(b.type);
  const body = qsb || md ? qsb || toLiveHTML(b.text) : !b.text.trim() ? `<span class="nb-ph">${PH[b.type] || BLOCK_PH}</span>` : b.type === 'table' ? tableHTML(b.text)
    : `<pre class="nb-code">${esc(b.text)}</pre>`;
  // Lo que va delante del texto: el número, la casilla o el icono del destacado
  const lead = b.type === 'ol' ? `<span class="nb-num" aria-hidden="true">${ctx.nums.get(b.id) || 1}.</span>`
    : b.type === 'todo' ? `<button type="button" class="nb-check" role="checkbox" aria-checked="${!!b.checked}" aria-label="Hecho" data-todo="${b.id}">${icon('check', { size: 13 })}</button>`
    : b.type === 'callout' ? `<button type="button" class="nb-icon" data-callout-icon="${b.id}" aria-label="Cambiar el icono" title="Cambiar el icono">${esc(b.icon || '💡')}</button>` : '';
  // En los títulos: estudiar el apartado entero (el título y lo que cuelga de él)
  let sec = '', fold = '', secOf = false;
  const p = curPage();
  if (p && ['h1', 'h2', 'h3'].includes(b.type)) {
    const ids = new Set(sectionIds(p.blocks, b.id));
    // Plegar el apartado (solo si tiene algo debajo)
    if (ids.size > 1 || b.collapsed) fold = `<button type="button" class="nb-fold" data-fold="${b.id}" tabindex="-1" aria-expanded="${!b.collapsed}" aria-label="${b.collapsed ? 'Desplegar' : 'Plegar'} el apartado" title="${b.collapsed ? `Desplegar (${plural(ids.size - 1, 'bloque', 'bloques')})` : 'Plegar el apartado'}">${icon('chevron-right', { size: 15 })}</button>`;
    const secCards = cardList().filter(c => c.page_id === p.id && ids.has(c.block_id));
    if (secCards.length) { cards = secCards; secOf = true; }
  }
  const ind = b.indent ? ` data-ind="${b.indent}" style="--ind:${b.indent}"` : '';
  return `<div class="nb nb-${b.type}${qsb ? ' nb-qs' : ''}${b.type === 'todo' && b.checked ? ' is-done' : ''}${b.collapsed && fold ? ' is-collapsed' : ''}${cls}" data-block="${b.id}"${ind}>${bar}${gripBtn(b.id)}${fold}${lead}<div class="nb-text${md ? ' md' : ''}" data-edit-block="${b.id}"${md ? ` data-ph="${PH[b.type] || BLOCK_PH}"` : ''}>${body}</div>${sec}
    ${cards.length ? cardsPill(b.id, cards, secOf) : ''}</div>`;
}
export function renderPage() {
  const p = S.pages.get(S.pageId);
  if (S.sugRev && S.sugRev.pageId !== S.pageId) endSugReview();
  if (!p) return go('notes');
  if (!p.blocks.length) p.blocks.push(newBlock());
  const cards = pageCards(p.id);
  const total = [...cards.values()].reduce((s, l) => s + l.length, 0);
  const scope = `page:${p.id}`, withMap = total > 1 && hasMap(scope);
  if (!withMap && mapOn(scope)) S.mapView = null;
  const rv = rvOn(p), read = readOn(p), mapped = !rv && withMap && mapOn(scope);
  const empty = isEmptyPage(p) && !rv && !read;
  // Una sola acción principal arriba: estudiar lo que toca de este apunte (o volver a la tanda, si se vino de ella)
  const pend = total ? pendingIn(scope) : 0;
  const study = S.session ? '<button type="button" class="primary small-btn pg-study" data-act="back-study">Volver al estudio</button>'
    : pend ? `<button type="button" class="primary small-btn pg-study" data-start="${scope}" aria-label="Estudiar este apunte: ${plural(pend, 'pregunta', 'preguntas')}${pend < total ? ' hoy' : ''}">Estudiar · ${pend}</button>` : '';
  main.innerHTML = `<div class="pg-top${rv ? ' is-review' : ''}" id="pgTop">
      <button type="button" class="back-round pg-back" data-nfolder="${pageFolder(p) || ''}" aria-label="Volver">${icon('chevron-left', { size: 22 })}</button>
      ${noteCrumbs(pageFolder(p), pageTitle(p))}
      <button type="button" class="pg-where" data-act="pg-where" aria-label="Ir a otro apartado" hidden><small>${esc(pageTitle(p))}</small><span><b></b>${icon('chevron-down', { size: 15 })}</span></button>
      <span class="spacer"></span>
      <span id="pgSaved" class="pg-saved" aria-live="polite"></span>
      <span class="pg-hist" role="group" aria-label="Deshacer y rehacer" ${read || rv ? 'hidden' : ''}>
        <button type="button" class="iconbtn" data-act="pg-undo" aria-label="Deshacer" title="Deshacer (Ctrl+Z)" disabled>${icon('undo-2', { size: 18 })}</button>
        <button type="button" class="iconbtn" data-act="pg-redo" aria-label="Rehacer" title="Rehacer (Ctrl+Mayús+Z)" disabled>${icon('redo-2', { size: 18 })}</button></span>
      <button type="button" class="iconbtn pg-more" data-act="page-menu" aria-label="Más opciones" title="Más opciones" aria-haspopup="dialog">${icon('ellipsis', { size: 20 })}</button>
      ${study}</div>
    <div class="pg-head">
      <h1 class="sr" id="pgH1">${esc(p.title || 'Apunte sin título')}</h1>
      <div class="pg-titlerow">${p.icon ? `<span class="pg-icon" aria-hidden="true">${esc(p.icon)}</span>` : ''}
      <textarea id="pgTitle" class="pg-title" rows="1" maxlength="120" placeholder="Título del apunte" aria-label="Título" enterkeyhint="done" ${read || rv ? 'readonly' : ''}>${esc(p.title || '')}</textarea></div>
      <div class="pg-moderow">${modeSeg(p)}<span class="spacer"></span><button type="button" class="pg-tocbtn" data-act="toc" aria-label="Índice" title="Índice del apunte" aria-haspopup="true" hidden>${icon('list', { size: 18 })}</button></div>
    </div>
    <p id="pgSugNote" class="pg-sugnote" hidden></p>
    ${rv ? reviewIntro() : ''}
    ${mapped ? `<div class="pg-mapback"><button type="button" class="ghost small-btn" data-map-view="" data-scope="${esc(scope)}">${icon('chevron-left', { size: 16 })} Volver al apunte</button></div>${mapHTML(scope)}` : ''}
    <div class="pg-body${rv ? ' is-review' : ''}${read ? ' is-read' : ''}"><div class="pg-blocks" id="pgBlocks" ${mapped ? 'hidden' : ''}>${blocksHTML(p, cards)}</div>
    ${rv ? '<aside class="rv-panel" id="rvPanel" aria-label="Repasando"></aside>' : ''}</div>
    ${rv ? '<div class="rv-foot" id="rvFoot"></div>' : ''}
    ${empty ? `<div class="pg-start" id="pgStart"><p class="pg-start-h">Para empezar</p><div class="pg-start-row">
      <button type="button" class="pg-chip" data-act="start-type" data-type="h1">${icon('heading-1', { size: 16 })} Título</button>
      <button type="button" class="pg-chip" data-act="start-type" data-type="li">${icon('list', { size: 16 })} Lista</button>
      <button type="button" class="pg-chip" data-act="import-into-page">${icon('upload', { size: 16 })} Importar</button>
      <button type="button" class="pg-chip" data-act="start-paste">${icon('clipboard', { size: 16 })} Pegar texto</button></div>
      <p class="muted small">O escribe <kbd>/</kbd> para elegir cualquier bloque</p></div>` : ''}
    <div class="pg-adds${empty ? ' is-empty' : ''}" ${mapped || rv || read ? 'hidden' : ''}><button type="button" class="pg-add" data-act="block-menu" aria-haspopup="listbox">${icon('plus', { size: 15 })} Bloque</button><span class="muted small pg-slash">o escribe <kbd>/</kbd> en una línea vacía</span></div>
    ${read && !mapped ? `<button type="button" class="pg-pencil" data-act="pg-mode" data-mode="write" aria-label="Escribir" title="Escribir">${icon('pencil', { size: 20 })}</button>` : ''}
    <section id="pgLinks" class="pg-links" aria-label="Apuntes que enlazan a este"></section>
    <nav id="pgToc" class="pg-toc" aria-label="Índice del apunte" hidden></nav>
    <div id="blkBar" class="selbar blk-bar" role="toolbar" aria-label="Bloques seleccionados" hidden></div>
    <div id="kbBar" class="kb-bar" role="toolbar" aria-label="Al escribir"></div>
    ${selBarHTML()}`;
  histStart(p);
  if (S.bsel?.pageId !== p.id) S.bsel = null;
  growTitle();
  fitCrumbs();
  requestAnimationFrame(fitCrumbs);
  afterBlocksDrawn();
  drawReview();
  pageWhere();
  if (empty) { const t = $('#pgBlocks .nb-text'); if (t) t.dataset.ph = 'Escribe aquí'; }
  placeModeSeg();
}
// En el ordenador, la cabecera en una fila: ruta, Leer · Escribir · Repasar, deshacer, «Guardado», «…» y «Estudiar»
const WIDE = matchMedia('(min-width: 900px)');
function placeModeSeg() {
  const seg = $('.pg-mode'), top = $('#pgTop'), row = $('.pg-moderow');
  if (!seg || !top || !row) return;
  if (WIDE.matches && seg.parentElement !== top) top.querySelector('.spacer').after(seg);
  else if (!WIDE.matches && seg.parentElement !== row) row.prepend(seg);
}
WIDE.addEventListener?.('change', () => { if (S.view === 'page') placeModeSeg(); });
// Un apunte recién creado: un solo párrafo vacío
const isEmptyPage = p => p.blocks.length === 1 && p.blocks[0].type === 'p' && !p.blocks[0].text.trim();
// Los atajos para empezar un apunte vacío
export function startType(type) {
  const p = curPage(), b = p?.blocks[0];
  if (!b) return;
  $('#pgStart')?.remove();
  $('.pg-adds')?.removeAttribute('hidden');
  retypeBlock(b, type);
}
export async function startPaste() {
  const p = curPage();
  if (!p) return;
  let t = '';
  try { t = await navigator.clipboard.readText(); } catch { t = ''; }
  if (!t.trim()) { editBlock(p.blocks[0].id); return toast('Pega aquí el texto: mantén pulsado y elige «Pegar»'); }
  histRecord();
  p.blocks = textToBlocks(t);
  if (!p.blocks.length) p.blocks.push(newBlock());
  savePageSoon(p);
  renderPage();
}
/* ---------- Con texto seleccionado: la barra azul y el panel de formato ---------- */
// El último color de texto usado (la «A» de la barra lo pone de un toque)
const LAST_COLOR = 'flaski-ultimo-color';
export const lastColor = () => { try { return localStorage.getItem(LAST_COLOR) || 'red'; } catch { return 'red'; } };
const FB = (kind, glyph, label, extra = '') => `<span class="fp-it"><button type="button" class="fp-b" data-nfmt="${kind}" aria-label="${label}" title="${label}" ${extra}>${glyph}</button><small aria-hidden="true">${label}</small></span>`;
const GL = { b: '<b>B</b>', i: '<i>I</i>', u: '<u>U</u>', s: '<s>S</s>', sup: 'x<sup>2</sup>', sub: 'x<sub>2</sub>', fx: '<span class="fx">∑</span>', tag: '#', fn: '¹', ruby: '<ruby>漢<rt>かん</rt></ruby>' };
function selBarHTML() {
  const c = lastColor();
  return `<div id="selBar" class="selbar" role="toolbar" aria-label="Con el texto seleccionado" hidden>
      <button type="button" class="sb-type" data-act="sb-type" aria-haspopup="true" aria-label="Tipo de bloque"></button>
      <span class="sb-fmt fmt-btns" role="group" aria-label="Formato">
        <button type="button" class="fmt" data-nfmt="b" title="Negrita · **texto** (Ctrl+B)" aria-label="Negrita"><b>B</b></button>
        <button type="button" class="fmt" data-nfmt="i" title="Cursiva · *texto* (Ctrl+I)" aria-label="Cursiva"><i>I</i></button>
        <button type="button" class="fmt sb-color" data-nfmt="color" data-color="${c}" title="Color: ${COLOR_LABEL[c].toLowerCase()}" aria-label="Color ${COLOR_LABEL[c].toLowerCase()}"><span class="fmt-a" style="--a:var(--c-${c})">A</span></button>
        <button type="button" class="fmt" data-act="fmt-panel" title="Más formato" aria-label="Más formato" aria-haspopup="true" aria-expanded="false">${icon('ellipsis', { size: 18 })}</button>
      </span>
      <span class="sb-kb"><button type="button" class="fmt" data-act="fmt-panel" aria-label="Volver al teclado" title="Volver">${icon('keyboard', { size: 20 })}</button><b>Formato</b></span>
      <span class="spacer selbar-sep"></span>
      <span class="sb-pill"><button type="button" class="sb-cloze" data-act="sel-cloze" title="Convertir en hueco">Hueco</button><span class="sb-pdiv" aria-hidden="true"></span><button type="button" class="sb-card" data-act="sel-card">＋ Pregunta</button></span>
      <button type="button" class="sb-done" data-act="sel-done">Hecho</button></div>
    <div id="fmtPanel" class="fmt-panel" role="dialog" aria-label="Formato" hidden>
      <div class="fp-head"><b>Estilo</b><span class="spacer"></span><button type="button" class="link fp-clear" data-nfmt="clear">Quitar formato</button><button type="button" class="fp-help" data-act="fmt-help" aria-label="Formato y atajos" title="Formato y atajos">?</button></div>
      <div class="fp-row"><span class="fp-grp">${FB('b', GL.b, 'Negrita')}${FB('i', GL.i, 'Cursiva')}${FB('u', GL.u, 'Subrayado')}${FB('s', GL.s, 'Tachado')}</span><span class="fp-grp">${FB('code', icon('code', { size: 18 }), 'Código')}${FB('fx', GL.fx, 'Fórmula')}</span></div>
      <div class="fp-row"><span class="fp-grp">${FB('sup', GL.sup, 'Exponente')}${FB('sub', GL.sub, 'Subíndice')}</span><span class="fp-grp">${FB('link', icon('link', { size: 18 }), 'Enlace web')}${FB('wiki', icon('notebook-text', { size: 18 }), 'Enlace a apunte')}</span></div>
      <div class="fp-row"><span class="fp-grp">${FB('tag', GL.tag, 'Etiqueta')}${FB('fn', GL.fn, 'Nota al pie')}${FB('cm', icon('message-square', { size: 18 }), 'Comentario')}</span><span class="fp-grp">${FB('ruby', GL.ruby, 'Furigana')}</span></div>
      <p class="fp-h">Color del texto</p>
      <div class="fp-sw">${['default', ...TEXT_COLORS].map(c => `<button type="button" class="fp-col" data-nfmt="color" data-color="${c}" aria-label="Texto ${c === 'default' ? 'sin color' : COLOR_LABEL[c].toLowerCase()}" title="${c === 'default' ? 'Sin color' : COLOR_LABEL[c]}"><span class="tc-${c}">A</span></button>`).join('')}</div>
      <p class="fp-h">Resaltar</p>
      <div class="fp-sw">${['default', ...TEXT_COLORS].map(c => `<button type="button" class="fp-col fp-hl hl-${c}" data-nfmt="bg" data-color="${c}" aria-label="Resaltar ${c === 'default' ? 'sin color' : COLOR_LABEL[c].toLowerCase()}" title="${c === 'default' ? 'Sin resaltar' : COLOR_LABEL[c]}">${c === 'default' ? icon('ban', { size: 16 }) : ''}</button>`).join('')}</div>
    </div>`;
}
// «…» de la barra: el panel de formato (en el sitio del teclado; en el ordenador, debajo de la barra)
export function toggleFmtPanel(force) {
  const pn = $('#fmtPanel'), bar = $('#selBar');
  if (!pn || !bar) return;
  const open = force ?? pn.hidden;
  pn.hidden = !open;
  bar.classList.toggle('is-panel', open);
  document.body.classList.toggle('pg-fmtpanel', open);
  bar.querySelector('.sb-fmt [data-act="fmt-panel"]')?.setAttribute('aria-expanded', String(open));
  const ed = document.activeElement?._live ? document.activeElement : null;
  if (ed) { if (open) ed.setAttribute('inputmode', 'none'); else ed.removeAttribute('inputmode'); }
  if (open) placeFmtPanel();
}
const closeFmtPanel = () => { if (!$('#fmtPanel')?.hidden) toggleFmtPanel(false); };
function placeFmtPanel() {
  const pn = $('#fmtPanel'), bar = $('#selBar');
  if (!pn || pn.hidden || !bar) return;
  if (!bar.classList.contains('float')) { pn.classList.remove('is-drop'); pn.style.left = pn.style.top = ''; return; }
  pn.classList.add('is-drop');
  const r = bar.getBoundingClientRect(), w = pn.offsetWidth, h = pn.offsetHeight;
  pn.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`;
  pn.style.top = `${r.bottom + 6 + h < innerHeight ? r.bottom + 6 : Math.max(8, r.top - h - 6)}px`;
}
// «a» con el último color: el botón de la barra lo recuerda
function rememberColor(c) {
  if (!c || c === 'default') return;
  try { localStorage.setItem(LAST_COLOR, c); } catch { /* sin almacenamiento */ }
  const b = $('#selBar .sb-color');
  if (b) { b.dataset.color = c; b.querySelector('.fmt-a').style.setProperty('--a', `var(--c-${c})`); b.setAttribute('aria-label', `Color ${COLOR_LABEL[c].toLowerCase()}`); b.title = `Color: ${COLOR_LABEL[c].toLowerCase()}`; }
}
// Los estilos que no son una marca a los dos lados: quitar formato, enlaces, etiqueta, nota al pie y furigana
function specialFormat(kind, src, a, b) {
  const sel = src.slice(a, b);
  if (kind === 'clear') {
    const all = nodesOf(parse(src));
    // Todo lo que toca la selección, entero (también si solo se ha seleccionado lo de dentro)
    for (let changed = true; changed;) { changed = false; for (const n of all) if (n.s < b && n.e > a && (n.s < a || n.e > b)) { a = Math.min(a, n.s); b = Math.max(b, n.e); changed = true; } }
    // (un comentario deja su texto; una nota al pie, su número)
    const plainSel = toPlain(src.slice(a, b).replace(/%%([\s\S]*?)%%/g, '$1').replace(/\[\^([^\]]+)\]/g, '$1'));
    return { text: src.slice(0, a) + plainSel + src.slice(b), a, b: a + plainSel.length };
  }
  if (kind === 'link') { const t = `[${sel || 'enlace'}](https://)`; return { text: src.slice(0, a) + t + src.slice(b), a: a + t.length - 9, b: a + t.length - 1 }; }
  if (kind === 'tag') { const t = '#' + (sel.trim().replace(/\s+/g, '-') || 'tema'); return { text: src.slice(0, a) + t + src.slice(b), a: a + 1, b: a + t.length }; }
  if (kind === 'ruby') {
    if (!sel || ![...sel].every(ch => /[㐀-䶿一-鿿豈-﫿々〆ヶ]/.test(ch))) { toast('Selecciona los kanji para ponerles su lectura'); return null; }
    return { text: src.slice(0, b) + '[]' + src.slice(b), a: b + 1, b: b + 1 };
  }
  if (kind === 'fn') {
    const p = curPage(), used = new Set((p?.blocks || []).flatMap(x => [...String(x.text).matchAll(/\[\^(\d+)\]/g)].map(m => +m[1])));
    let n = 1; while (used.has(n)) n++;
    S.fnAdd = n;   // su definición va al final del apunte (al salir del bloque)
    return { text: src.slice(0, b) + `[^${n}]` + src.slice(b), a: b + String(n).length + 3, b: b + String(n).length + 3 };
  }
  return undefined;
}
function addFootnote() {
  const n = S.fnAdd, p = curPage();
  S.fnAdd = null;
  if (!n || !p) return;
  const nb = newBlock();
  nb.text = `[^${n}]: `;
  p.blocks.push(nb);
  savePageSoon(p);
  $('#pgBlocks')?.insertAdjacentHTML('beforeend', blockHTML(nb, [], blockCtx(p)));
  toast(`Nota ${n} añadida al final del apunte: escribe allí su texto`);
}
// «…» del apunte: tres grupos (este apunte, preguntas y más)
const pageHeads = p => p.blocks.filter(b => ['h1', 'h2', 'h3'].includes(b.type) && toPlain(b.text).trim());
export function pageMenu() {
  const p = curPage();
  if (!p) return;
  const total = [...pageCards(p.id).values()].reduce((s, l) => s + l.length, 0), scope = `page:${p.id}`;
  const row = (act, ic, label, hint = '', cls = '') => `<li><button type="button" class="pm-row${cls}" ${act}>${icon(ic, { size: 20 })}<span class="pm-l">${label}</span>${hint ? `<small>${hint}</small>` : ''}</button></li>`;
  openSheet(`<div class="pm">
    <p class="pm-h">Este apunte</p><ul class="pm-list">
      ${row('data-act="page-details"', 'info', 'Detalles', 'Lista, carpeta, etiquetas, icono')}
      ${total > 1 && hasMap(scope) ? row(`data-act="page-map"`, 'map', 'Mapa de preguntas') : ''}
      ${pageHeads(p).length >= 2 ? row('data-act="page-toc"', 'list', 'Índice') : ''}
      ${row('data-act="page-find"', 'search', 'Buscar y reemplazar')}
      ${canRead(p) ? row('data-act="ja-leer"', 'book-open-check', 'Cuánto entiendes', 'Las palabras nuevas de este texto') : ''}
      ${row(`data-p2="entuplan" data-key="page:${p.id}"`, 'target', 'En tu plan', 'Examen y fechas')}
    </ul>
    <p class="pm-h">Preguntas</p><ul class="pm-list">
      ${row('data-act="suggest-cards"', 'sugerencia', 'Sugerir preguntas')}
      ${row('data-act="ai-cards"', 'bot', 'Preguntas con IA')}
    </ul>
    <p class="pm-h">Más</p><ul class="pm-list">
      ${row('data-act="import-into-page"', 'upload', 'Importar', p.blocks.some(b => b.text.trim() || b.type === 'img' || b.type === 'hr') ? 'Se añade al final' : 'PDF, Word, Markdown…')}
      ${row('data-act="export-page"', 'download', 'Exportar o copiar como texto')}
      ${row('data-act="notes-help"', 'circle-help', 'Formato y atajos')}
      ${row('data-act="ask-delete-page"', 'trash-2', 'Borrar apunte', '', ' danger')}
    </ul></div>`);
}
// Detalles del apunte: el icono, dónde van sus preguntas, carpeta y etiquetas (se guarda al cambiar, sin «Guardar»)
export function pageDetails() {
  const p = curPage();
  if (!p) return;
  const prop = (ic, label, value, forId = '') => `<div class="prop"><${forId ? `label for="${forId}"` : 'span'} class="prop-k">${icon(ic, { size: 16 })} ${label}</${forId ? 'label' : 'span'}><div class="prop-v">${value}</div></div>`;
  const tags = (p.tags || []).map(id => S.tags.get(id)).filter(Boolean);
  openSheet(`<h2>Detalles</h2>
    <div class="dt-icon"><button type="button" class="pg-dicon" data-act="page-icon" aria-label="${p.icon ? 'Cambiar el icono' : 'Añadir icono'}">${p.icon ? esc(p.icon) : icon('smile-plus', { size: 22 })}</button>
      <span class="muted small">${p.icon ? 'Toca para cambiar el icono' : 'Toca para ponerle un icono'}</span></div>
    <div class="pg-props">
      ${prop('layers', 'Las preguntas van a', `<select id="pgDeck" class="prop-select" aria-label="Lista donde van las preguntas de este apunte"><option value="">Sin lista</option>${deckOptions(p.deck_id)}</select>`, 'pgDeck')}
      ${prop('folder', 'Carpeta', folderSelect('pgFolder', pageFolder(p) || '', null, 'Sin carpeta').replace('<select ', '<select class="prop-select" aria-label="Carpeta" '), 'pgFolder')}
      ${prop('tag', 'Etiquetas', `<span class="dt-tags">${tags.map(t => `<span class="dt-tag">${esc(t.name)}<button type="button" data-act="page-untag" data-tag="${t.id}" aria-label="Quitar ${esc(t.name)}">${icon('x', { size: 13 })}</button></span>`).join('')}<button type="button" class="link prop-add" data-act="page-tags">＋ Añadir</button></span>`)}
    </div>
    <div class="btnrow"><span class="spacer"></span><button type="button" class="ghost" data-act="close-sheet">Hecho</button></div>`);
}
export function pageUntag(id) {
  const p = curPage();
  if (!p) return;
  p.tags = (p.tags || []).filter(x => x !== id);
  savePageSoon(p);
  pageDetails();
}
// El icono: un toque en un emoji y queda puesto (buscador, «Para estudiar» y los recientes)
export function pageIconSheet() {
  const p = curPage();
  if (!p) return;
  const grid = list => `<div class="pi-grid">${list.map(e => `<button type="button" class="pi-e" data-page-emoji="${esc(e)}" aria-label="${esc(e)}">${esc(e)}</button>`).join('')}</div>`;
  const rec = recentEmoji().slice(0, 16);
  openSheet(`<h2>Icono del apunte</h2>
    <input type="search" id="piSearch" class="pi-search" placeholder="Busca un emoji: libro, química, mapa…" aria-label="Buscar un emoji" autocomplete="off">
    <div id="piList"><p class="pi-h">Para estudiar</p>${grid(STUDY_EMOJI)}${rec.length ? `<p class="pi-h">Recientes</p>${grid(rec)}` : ''}</div>
    <div class="btnrow">${p.icon ? '<button type="button" class="link danger" data-act="page-icon-clear">Quitar icono</button>' : ''}<span class="spacer"></span><button type="button" class="ghost" data-act="page-details">Volver</button></div>`);
}
let piTimer = 0;
export function filterPageIcon(q) {
  clearTimeout(piTimer);
  piTimer = setTimeout(async () => {
    const el = $('#piList');
    if (!el) return;
    if (!q.trim()) return pageIconSheet();
    const hits = await searchEmoji(q);
    el.innerHTML = hits.length ? `<div class="pi-grid">${hits.map(e => `<button type="button" class="pi-e" data-page-emoji="${esc(e)}" aria-label="${esc(e)}">${esc(e)}</button>`).join('')}</div>` : '<p class="muted pi-none">No hay ningún emoji con ese nombre</p>';
  }, 120);
}
export function setPageIcon(e) {
  const p = curPage();
  if (!p) return;
  p.icon = e || '';
  if (e) useEmoji(e);
  savePageSoon(p);
  renderPage();
  pageDetails();
}
// El apartado en el que estás (el último título que ya ha pasado por debajo de la barra de arriba)
function currentHead(p = curPage()) {
  const top = $('#pgTop');
  if (!p || !top) return null;
  const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
  const limit = atEnd ? innerHeight * 0.75 : top.getBoundingClientRect().bottom + 60;   // (el índice deja el apartado a 90 px de arriba)
  let cur = null;
  for (const h of pageHeads(p)) {
    const el = document.querySelector(`#pgBlocks [data-block="${h.id}"]`);
    if (el && !el.classList.contains('is-folded') && el.getBoundingClientRect().top < limit) cur = h;
  }
  return cur;
}
export function openTocSheet() {
  const p = curPage();
  if (!p) return;
  const heads = pageHeads(p), cur = currentHead(p), min = Math.min(...heads.map(h => +h.type[1]));
  const cards = pageCards(p.id);
  openSheet(`<h2>Índice</h2>${cur ? `<p class="muted small toc-now">Estás en «${esc(toPlain(cur.text))}»</p>` : ''}
    <div class="toc-sheet">${heads.map(h => {
      const n = sectionIds(p.blocks, h.id).reduce((s, id) => s + (cards.get(id)?.length || 0), 0);
      const st = n ? statusOf(sectionIds(p.blocks, h.id).flatMap(id => cards.get(id) || [])) : '';
      return `<button type="button" class="toc-row${h === cur ? ' is-cur' : ''}" data-toc="${h.id}" style="--lvl:${+h.type[1] - min}"${h === cur ? ' aria-current="true"' : ''}><span>${esc(toPlain(h.text))}</span>${n ? `<span class="nb-cards st-${st}" aria-label="${plural(n, 'pregunta', 'preguntas')}"><i aria-hidden="true"></i>${n}</span>` : ''}</button>`;
    }).join('')}</div>`);
}
// Al bajar, la barra de arriba dice en qué apartado estás; al tocarla se abre el índice
let whereTick = 0;
export function pageWhere() {
  const top = $('#pgTop'), head = $('.pg-head'), w = $('.pg-where');
  if (!top || !head || !w) return;
  const past = head.getBoundingClientRect().bottom < top.getBoundingClientRect().bottom;
  top.classList.toggle('is-scrolled', past);
  w.hidden = !past;
  if (!past) return;
  // (abajo del todo, el último apartado que se ve: el del final no siempre llega a subir hasta la barra)
  const p = curPage(), cur = currentHead(p);
  const sec = cur ? toPlain(cur.text) : '';
  w.querySelector('b').textContent = sec || pageTitle(p);
  w.querySelector('small').hidden = !sec;
  w.classList.toggle('no-toc', pageHeads(p).length < 2);
}
// (como mucho cada 60 ms, y siempre al final: sin requestAnimationFrame, que en una pestaña de fondo no llega)
addEventListener('scroll', () => {
  if (S.view !== 'page' || whereTick) return;
  pageWhere();
  whereTick = setTimeout(() => { whereTick = 0; if (S.view === 'page') pageWhere(); }, 60);
}, { passive: true });
// «Ver en el apunte»: con el bloque ya pintado (y tras subir arriba al cambiar de pantalla), se lleva al centro y se resalta
export function focusPageBlock() {
  const id = S.focusBlock;
  if (!id) return;
  S.focusBlock = null;
  revealBlock(id);
  const find = () => document.querySelector(`#pgBlocks [data-block="${id}"]`);
  if (!find()) return;
  find().classList.add('flash');
  // Cuando la vista ya está pintada (dos fotogramas) y otra vez al poco, por si algo la ha movido (letras, imágenes)
  const show = () => { const el = find(); if (!el) return; el.classList.add('flash'); const r = el.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight) el.scrollIntoView({ block: 'center' }); };
  requestAnimationFrame(() => requestAnimationFrame(show));
  setTimeout(show, 350);
}
export const curPage = () => S.pages.get(S.pageId);
// El título es un cuadro de varias líneas que crece con el texto (en el móvil, uno largo no se corta)
export function growTitle() {
  const t = $('#pgTitle');
  if (!t) return;
  // Títulos largos, con letra más pequeña (como en las listas)
  t.classList.toggle('is-long', t.value.length > 40 && t.value.length <= 70);
  t.classList.toggle('is-longer', t.value.length > 70);
  t.style.height = 'auto';
  t.style.height = t.scrollHeight + 'px';
}
addEventListener('resize', () => { if (S.view === 'page') { growTitle(); fitCrumbs(); } });
// La ruta de arriba, si no cabe, se corta en una palabra entera con «…» (y nunca tras un paréntesis sin cerrar)
export function fitCrumbs() {
  for (const el of document.querySelectorAll('.pg-top .crumb-cur')) {
    const full = el.dataset.full || el.textContent;
    el.dataset.full = full; el.textContent = full; el.removeAttribute('title');
    if (!el.clientWidth) continue;   // aún sin pintar: se mide en el siguiente fotograma
    const w = full.split(' ');
    while (el.scrollWidth > el.clientWidth + 1 && w.length > 1) {
      w.pop();
      let t = w.join(' ');
      const open = t.lastIndexOf('(');
      if (open > t.lastIndexOf(')') && open > 0) t = t.slice(0, open);
      el.textContent = t.replace(/[\s,;:·(–-]+$/, '') + '…';
      el.title = full;
    }
  }
}
// Intro en el título no añade una línea: termina de escribirlo
// Intro en el título: termina de escribirlo y baja al primer bloque de texto
document.addEventListener('keydown', e => {
  if (e.target.id !== 'pgTitle' || e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault(); e.target.blur();
  const first = curPage()?.blocks.find(b => !NO_TEXT.includes(b.type));
  if (first) editBlock(first.id);
});
// Quitar del DOM el bloque que tiene el foco dispara «focusout» a mitad del cambio: mientras se
// repinta, ese aviso se ignora (lo escrito ya se ha guardado antes).
let repainting = false;
export function repaint(fn) { repainting = true; try { fn(); } finally { repainting = false; } }
// Vuelve a pintar los bloques y deja editando uno (con el cursor en «caret»)
export function redrawBlocks(editId, caret) {
  const p = curPage(), cards = pageCards(p.id);
  repaint(() => { $('#pgBlocks').innerHTML = blocksHTML(p, cards); });
  afterBlocksDrawn();
  if (editId) editBlock(editId, caret);
}
// Tras pintar los bloques: el índice, los enlaces de otros apuntes, la búsqueda abierta y la selección
function afterBlocksDrawn() {
  paintGaps();
  refreshStudy();
  updateToc();
  updateLinks();
  if (S.find?.open) runFind(true);
  updateHistBtns();
  paintBlockSel();
  scheduleSugMarks(150);
}
const blockById = id => curPage()?.blocks.find(x => x.id === id);
// Un bloque dentro de un apartado plegado: se despliega lo necesario para verlo
function revealBlock(id) {
  const p = curPage();
  if (!p || !hiddenIds(p.blocks).has(id)) return false;
  for (const b of p.blocks) if (b.collapsed && sectionIds(p.blocks, b.id).includes(id)) delete b.collapsed;
  savePageSoon(p);
  if ($('#pgBlocks')) redrawBlocks();
  return true;
}
export function toggleFold(id) {
  const p = curPage(), b = blockById(id);
  if (!b) return;
  const open = document.querySelector('[data-block-input]');
  if (open) commitBlockEl(open);
  if (b.collapsed) delete b.collapsed; else b.collapsed = true;
  savePageSoon(p);
  redrawBlocks();
}

/* ---------- Deshacer y rehacer en todo el apunte (Ctrl+Z / Ctrl+Mayús+Z) ----------
   Cada cambio guarda una copia del apunte; lo que se escribe seguido en un bloque cuenta como un solo paso.
   Al deshacer, el cursor vuelve a donde estaba el cambio. */
export const H = { id: null, list: [], i: 0, t: 0, kind: '' };
let histApplying = false;
function histFocus() {
  const a = document.activeElement;
  if (a?.dataset?.blockInput) return { id: a.dataset.blockInput, a: a.selectionStart, b: a.selectionEnd };
  const t = a?.closest?.('[data-table-ed]');
  return t ? { id: t.dataset.tableEd } : null;
}
function histStart(p) {
  if (H.id !== p.id) Object.assign(H, { id: p.id, list: [{ json: JSON.stringify(p.blocks), focus: null }], i: 0, t: 0, kind: '' });
}
export function histRecord(kind = 'cmd') {
  const p = curPage();
  if (!p || histApplying || S.view !== 'page' || H.id !== p.id) return;
  const json = JSON.stringify(p.blocks), top = H.list[H.i], focus = histFocus(), now = Date.now();
  if (top.json === json) { if (focus) top.focus = focus; return; }
  if (kind === 'type' && H.kind === 'type' && H.i > 0 && now - H.t < 1500 && top.focus?.id === focus?.id) Object.assign(top, { json, focus });
  else {
    H.list.length = H.i + 1;
    H.list.push({ json, focus });
    if (H.list.length > 300) H.list.shift();
    H.i = H.list.length - 1;
  }
  H.t = now; H.kind = kind;
  updateHistBtns();
}
function updateHistBtns() {
  const u = $('.pg-hist [data-act="pg-undo"]'), r = $('.pg-hist [data-act="pg-redo"]');
  if (u) u.disabled = !(H.id === S.pageId && H.i > 0);
  if (r) r.disabled = !(H.id === S.pageId && H.i < H.list.length - 1);
}
export function histTravel(dir) {
  const p = curPage(), j = H.i + dir;
  if (!p || H.id !== p.id) return;
  if (j < 0 || j >= H.list.length) return toast(dir < 0 ? 'No hay nada que deshacer' : 'No hay nada que rehacer');
  const from = H.list[H.i], to = H.list[j];
  H.i = j; H.kind = 'cmd';
  histApplying = true;
  try {
    p.blocks = JSON.parse(to.json);
    closeBlockMenu(); closeOps(); closeWikiMenu();
    S.bsel = null;
    // El cursor, donde estaba el cambio que se deshace (o el que se rehace)
    const f = [dir < 0 ? from.focus : to.focus, dir < 0 ? to.focus : from.focus].find(x => x && p.blocks.some(b => b.id === x.id));
    savePageSoon(p);
    redrawBlocks(f?.id, f && f.a != null ? { a: f.a, b: f.b } : null);
  } finally { histApplying = false; }
  updateHistBtns();
}
document.addEventListener('live-history', e => { if (S.view === 'page') { e.preventDefault(); histTravel(e.detail); } });

/* ---------- Mover, duplicar, borrar, sangrar y convertir bloques ---------- */
function moveSel(ids, dir) {
  const p = curPage(), next = moveBlocks(p.blocks, ids, dir);
  if (!next) return false;
  p.blocks = next;
  savePageSoon(p);
  return true;
}
// Copia los bloques (con su apartado plegado o sus subpuntos) justo detrás; devuelve las copias
function duplicateBlocks(ids) {
  const p = curPage(), take = new Set();
  let last = -1;
  p.blocks.forEach((b, i) => {
    if (!ids.includes(b.id)) return;
    const [a, z] = unitOf(p.blocks, i);
    for (let k = a; k <= z; k++) take.add(k);
    last = Math.max(last, z);
  });
  if (last < 0) return [];
  const copies = [...take].sort((x, y) => x - y).map(k => ({ ...JSON.parse(JSON.stringify(p.blocks[k])), id: blockId() }));
  p.blocks.splice(last + 1, 0, ...copies);
  savePageSoon(p);
  return copies;
}
// Borra bloques (un título plegado, con su apartado). Las tarjetas que salían de ellos pasan al bloque de antes
function deleteBlocks(ids) {
  const p = curPage(), gone = new Set(ids);
  for (const id of ids) if (blockById(id)?.collapsed) sectionIds(p.blocks, id).forEach(x => gone.add(x));
  const first = p.blocks.findIndex(b => gone.has(b.id));
  const keep = p.blocks.filter(b => !gone.has(b.id));
  const near = keep[Math.max(0, first - 1)] || null;
  if (near) for (const id of gone) moveCards(id, near.id);
  p.blocks = keep.length ? keep : [newBlock()];
  savePageSoon(p);
  return near && keep.length ? near : p.blocks[0];
}
// Tab / Mayús+Tab: los subpuntos se mueven con su punto
function indentBlocks(ids, dir) {
  const p = curPage(), done = new Set();
  let changed = false;
  for (const id of ids) {
    const i = p.blocks.findIndex(x => x.id === id);
    if (done.has(id) || !canIndent(p.blocks, i, dir)) continue;
    const [a, z] = unitOf(p.blocks, i);
    for (let k = a; k <= z; k++) {
      const b = p.blocks[k];
      if (done.has(b.id) || !INDENTABLE.includes(b.type)) continue;
      const d = Math.max(0, Math.min(MAX_INDENT, (b.indent || 0) + dir));
      if (d) b.indent = d; else delete b.indent;
      done.add(b.id);
    }
    changed = true;
  }
  if (changed) savePageSoon(p);
  return changed;
}
const CONVERT = ['p', 'h1', 'h2', 'h3', 'li', 'ol', 'todo', 'quote', 'callout', 'code'];
function convertBlocks(ids, type) {
  const p = curPage();
  for (const id of ids) {
    const b = blockById(id);
    if (!b || !CONVERT.includes(b.type)) continue;
    b.type = type;
    if (type === 'todo' && b.checked == null) b.checked = false;
    if (type === 'callout' && !b.icon) b.icon = '💡';
    if (!INDENTABLE.includes(type)) delete b.indent;
    if (!['h1', 'h2', 'h3'].includes(type)) delete b.collapsed;
  }
  savePageSoon(p);
}

/* ---------- Selección de bloques (Esc, Mayús+clic, arrastrar por varios bloques, Ctrl+A) ---------- */
function visibleIds() {
  const p = curPage(), hid = hiddenIds(p?.blocks || []);
  return (p?.blocks || []).filter(b => !hid.has(b.id)).map(b => b.id);
}
export function selRange(fromId, toId) {
  const vis = visibleIds();
  let a = vis.indexOf(fromId), z = vis.indexOf(toId);
  if (a < 0 || z < 0) return [toId];
  if (a > z) [a, z] = [z, a];
  return vis.slice(a, z + 1);
}
// Los seleccionados, en el orden del apunte
export const selIds = () => (S.bsel ? curPage().blocks.filter(b => S.bsel.ids.has(b.id)).map(b => b.id) : []);
export function setBlockSel(ids, anchor = ids[0], head = ids[ids.length - 1]) {
  S.bsel = ids.length ? { pageId: S.pageId, ids: new Set(ids), anchor, head } : null;
  paintBlockSel();
}
function paintBlockSel() {
  const picking = !!S.bselMode;
  document.body.classList.toggle('pg-selecting', picking);
  document.querySelectorAll('#pgBlocks .nb').forEach(el => {
    const on = !!S.bsel?.ids.has(el.dataset.block);
    el.classList.toggle('is-sel', on);
    let box = el.querySelector(':scope > .nb-pick');
    if (picking && !box) { el.insertAdjacentHTML('afterbegin', '<span class="nb-pick" aria-hidden="true"></span>'); box = el.querySelector(':scope > .nb-pick'); }
    if (!picking) box?.remove();
    else box.innerHTML = on ? icon('check', { size: 14 }) : '';
  });
  const bar = $('#blkBar');
  if (!bar) return;
  // La barra, con varios bloques o al elegir con «Seleccionar» (con uno solo, basta su asa o el teclado)
  bar.hidden = !picking && (!S.bsel || S.bsel.ids.size < 2);
  if (bar.hidden) return;
  const n = S.bsel?.ids.size || 0;
  bar.innerHTML = `<button type="button" class="iconbtn bs-x" data-act="bsel-clear" aria-label="Quitar la selección" title="Quitar la selección (Esc)">${icon('x', { size: 18 })}</button>
    <span class="blk-count">${plural(n, 'bloque', 'bloques')}</span><span class="spacer"></span>
    <button type="button" class="bs-conv" data-act="bsel-ops" aria-haspopup="true" ${n ? '' : 'disabled'}>Convertir</button>
    <button type="button" class="iconbtn" data-act="bsel-dup" aria-label="Duplicar" title="Duplicar (Ctrl+D)" ${n ? '' : 'disabled'}>${icon('copy', { size: 18 })}</button>
    <button type="button" class="iconbtn" data-act="bsel-del" aria-label="Borrar" title="Borrar (Supr)" ${n ? '' : 'disabled'}>${icon('trash-2', { size: 18 })}</button>`;
}
// «Seleccionar» (desde el asa): cada bloque lleva una casilla y tocarlo lo marca o lo desmarca
export function startPicking(id) {
  closeOps();
  document.querySelector('[data-block-input]')?.blur();
  S.bselMode = true;
  setBlockSel(id ? [id] : []);
}
export function togglePick(id) {
  const ids = new Set(S.bsel?.ids || []);
  if (ids.has(id)) ids.delete(id); else ids.add(id);
  const list = visibleIds().filter(x => ids.has(x));
  S.bsel = { pageId: S.pageId, ids: new Set(list), anchor: list[0], head: list.at(-1) };
  paintBlockSel();
}
export function clearBlockSel() { if (S.bsel || S.bselMode) { S.bsel = null; S.bselMode = false; paintBlockSel(); } closeOps(); }
// Acciones sobre los bloques seleccionados (o sobre los de la lista «ids»)
export function blockAction(op, ids = selIds()) {
  const p = curPage();
  if (!p || !ids.length) return;
  const open = document.querySelector('[data-block-input]');
  if (open) commitBlockEl(open);
  closeOps();
  if (op === 'del') { const near = deleteBlocks(ids); S.bsel = null; S.bselMode = false; redrawBlocks(); toast(ids.length > 1 ? `${plural(ids.length, 'bloque borrado', 'bloques borrados')} · Ctrl+Z para deshacer` : 'Bloque borrado · Ctrl+Z para deshacer'); return near; }
  if (op === 'dup') { const c = duplicateBlocks(ids); redrawBlocks(); setBlockSel(c.map(x => x.id)); return; }
  if (op === 'up' || op === 'down') { if (moveSel(ids, op === 'up' ? -1 : 1)) { redrawBlocks(); document.querySelector(`[data-block="${ids[0]}"]`)?.scrollIntoView({ block: 'nearest' }); } return; }
  if (op === 'indent' || op === 'outdent') { if (indentBlocks(ids, op === 'indent' ? 1 : -1)) redrawBlocks(); return; }
  if (op === 'fold') { toggleFold(ids[0]); return; }
  if (op === 'select') return startPicking(ids[0]);
  if (op.startsWith('to:')) { convertBlocks(ids, op.slice(3)); redrawBlocks(); }
}
// Copiar o cortar bloques: en Markdown y con formato (al pegarlos en los apuntes vuelven a ser los mismos bloques)
function blocksToHTML(blocks) {
  return blocks.map(b => {
    const t = toHTML(b.text), ind = b.indent ? ` data-ind="${b.indent}"` : '';
    if (/^h[123]$/.test(b.type)) return `<${b.type}>${t}</${b.type}>`;
    if (b.type === 'li' || b.type === 'ol') return `<${b.type === 'li' ? 'ul' : 'ol'}><li${ind}>${t}</li></${b.type === 'li' ? 'ul' : 'ol'}>`;
    if (b.type === 'todo') return `<ul><li class="task-list-item"${ind}><input type="checkbox"${b.checked ? ' checked' : ''}>${t}</li></ul>`;
    if (b.type === 'quote' || b.type === 'callout') return `<blockquote>${t}</blockquote>`;
    if (b.type === 'code') return `<pre><code>${esc(b.text)}</code></pre>`;
    if (b.type === 'table') return tableHTML(b.text);
    if (b.type === 'hr') return '<hr>';
    if (b.type === 'img') return `<p>${esc(`![${b.text}](img:${b.src})`)}</p>`;
    return `<p${ind}>${t}</p>`;
  }).join('');
}
function copyBlocks(e, cut) {
  if (!S.bsel || S.view !== 'page' || !e.clipboardData) return;
  const a = document.activeElement;
  if (a?._live || a?.matches?.('input, textarea')) return;
  const p = curPage(), ids = selIds(), blocks = p.blocks.filter(b => ids.includes(b.id));
  e.preventDefault();
  e.clipboardData.setData('text/plain', pageToMarkdown({ title: '', blocks }, { comments: true }).trim());
  e.clipboardData.setData('text/html', blocksToHTML(blocks));
  if (cut) blockAction('del', ids);
  else toast(plural(blocks.length, 'bloque copiado', 'bloques copiados'));
}
document.addEventListener('copy', e => copyBlocks(e, false));
document.addEventListener('cut', e => copyBlocks(e, true));
// Teclas con bloques seleccionados (sin estar escribiendo)
function blockSelKey(e) {
  const ids = selIds(), mod = e.ctrlKey || e.metaKey;
  if (!ids.length) return false;
  const vis = visibleIds();
  if (e.key === 'Escape') { clearBlockSel(); return true; }
  if (e.key === 'Backspace' || e.key === 'Delete') { blockAction('del', ids); return true; }
  if (e.key === 'Enter' && !mod) { const id = S.bsel.head; clearBlockSel(); editBlock(id); return true; }
  if (e.key === 'Tab') { blockAction(e.shiftKey ? 'outdent' : 'indent', ids); return true; }
  if (mod && e.key.toLowerCase() === 'd') { blockAction('dup', ids); return true; }
  if (mod && e.key.toLowerCase() === 'a') { setBlockSel(vis); return true; }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    const dir = e.key === 'ArrowUp' ? -1 : 1;
    if (e.altKey || (mod && e.shiftKey)) { blockAction(dir < 0 ? 'up' : 'down', ids); return true; }
    const k = Math.max(0, Math.min(vis.length - 1, vis.indexOf(S.bsel.head) + dir));
    if (e.shiftKey) setBlockSel(selRange(S.bsel.anchor, vis[k]), S.bsel.anchor, vis[k]);
    else setBlockSel([vis[k]]);
    document.querySelector(`[data-block="${vis[k]}"]`)?.scrollIntoView({ block: 'nearest' });
    return true;
  }
  return false;
}
// Arrastrar el ratón por varios bloques (sin estar escribiendo) los selecciona enteros
export let justSelected = 0;
document.addEventListener('pointerup', () => {
  if (S.view !== 'page' || drag) return;
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return;
  const nbOf = n => (n?.nodeType === 1 ? n : n?.parentElement)?.closest?.('#pgBlocks .nb');
  const a = nbOf(sel.anchorNode), z = nbOf(sel.focusNode);
  if (!a || !z || a === z) return;
  setBlockSel(selRange(a.dataset.block, z.dataset.block), a.dataset.block, z.dataset.block);
  sel.removeAllRanges();
  justSelected = Date.now();
});

/* ---------- Asa de cada bloque: arrastrar para moverlo, clic para sus opciones ---------- */
export let drag = null;
document.addEventListener('pointerdown', e => {
  const g = e.target.closest?.('.nb-grip');
  if (!g || S.view !== 'page' || e.button > 0) return;
  e.preventDefault();
  drag = { id: g.dataset.grip, x: e.clientX, y: e.clientY, on: false, pid: e.pointerId, grip: g };
});
function startDrag() {
  const p = curPage();
  const open = document.querySelector('[data-block-input]');
  if (open) commitBlockEl(open);
  closeOps();
  const ids = S.bsel?.ids.has(drag.id) ? selIds() : [drag.id];
  // Lo que se mueve: los bloques y lo que llevan (apartado plegado, subpuntos)
  const idx = p.blocks.map((b, k) => (ids.includes(b.id) ? k : -1)).filter(k => k >= 0);
  const a = idx[0], z = Math.max(idx[idx.length - 1], unitOf(p.blocks, idx[idx.length - 1])[1]);
  drag.ids = p.blocks.slice(a, z + 1).map(b => b.id);
  drag.on = true;
  document.body.classList.add('dragging-blocks');
  drag.ids.forEach(id => document.querySelector(`[data-block="${id}"]`)?.classList.add('is-dragging'));
  let line = $('#dropLine');
  if (!line) { line = document.createElement('div'); line.id = 'dropLine'; line.className = 'drop-line'; document.body.appendChild(line); }
  line.hidden = false;
}
function dragOver(y) {
  if (y < 70) scrollBy(0, -12); else if (y > innerHeight - 90) scrollBy(0, 12);
  const els = [...document.querySelectorAll('#pgBlocks .nb')].filter(el => !drag.ids.includes(el.dataset.block) && !el.classList.contains('is-folded'));
  let before = null, ref = null;
  for (const el of els) { const r = el.getBoundingClientRect(); if (y < r.top + r.height / 2) { before = el.dataset.block; ref = r; break; } }
  drag.before = before;
  const box = $('#pgBlocks').getBoundingClientRect(), line = $('#dropLine');
  const last = els[els.length - 1]?.getBoundingClientRect();
  const top = ref ? ref.top - 2 : (last ? last.bottom + 1 : box.top);
  Object.assign(line.style, { top: `${top}px`, left: `${box.left}px`, width: `${box.width}px` });
}
document.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pid) return;
  if (!drag.on) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return; startDrag(); }
  e.preventDefault();
  dragOver(e.clientY);
});
function endDrag(cancel = false) {
  const d = drag;
  drag = null;
  document.body.classList.remove('dragging-blocks');
  const line = $('#dropLine');
  if (line) line.hidden = true;
  document.querySelectorAll('.is-dragging').forEach(el => el.classList.remove('is-dragging'));
  if (cancel || !d?.on) return;
  const p = curPage(), group = p.blocks.filter(b => d.ids.includes(b.id)), rest = p.blocks.filter(b => !d.ids.includes(b.id));
  let at = d.before ? rest.findIndex(b => b.id === d.before) : rest.length;
  if (at < 0) at = rest.length;
  rest.splice(at, 0, ...group);
  if (rest.every((b, k) => b === p.blocks[k])) return;
  p.blocks = rest;
  savePageSoon(p);
  redrawBlocks();
  d.ids.forEach(id => document.querySelector(`[data-block="${id}"]`)?.classList.add('flash'));
}
document.addEventListener('pointerup', e => {
  if (!drag || e.pointerId !== drag.pid) return;
  if (drag.on) return endDrag();
  const d = drag;
  drag = null;
  openOps(d.id, d.grip);
});
document.addEventListener('pointercancel', () => { if (drag) endDrag(true); });

/* ---------- Opciones de un bloque (clic en el asa) ---------- */
export function openOps(id, anchor) {
  if (!S.bsel?.ids.has(id)) setBlockSel([id]);
  const ids = selIds(), blocks = ids.map(blockById).filter(Boolean);
  const types = new Set(blocks.map(b => b.type));
  const one = types.size === 1 ? [...types][0] : null;
  const canConv = blocks.every(b => CONVERT.includes(b.type));
  const p = curPage();
  const i0 = p.blocks.findIndex(b => b.id === ids[0]);
  let el = $('#blkOps');
  if (!el) { el = document.createElement('div'); el.id = 'blkOps'; el.className = 'blk-menu blk-ops'; el.setAttribute('role', 'menu'); document.body.appendChild(el); }
  const item = (op, ic, label, key = '', cls = '') => `<button type="button" role="menuitem" class="blk-item${cls}" data-bop="${op}"><span class="blk-glyph" aria-hidden="true">${ic}</span><span class="blk-txt"><b>${label}</b></span>${key ? `<kbd>${key}</kbd>` : ''}</button>`;
  const heads = blocks.length === 1 && ['h1', 'h2', 'h3'].includes(one) && sectionIds(p.blocks, ids[0]).length > 1;
  el.innerHTML = `${canConv ? `<p class="ops-h">Convertir en</p><div class="ops-types">${CONVERT.map(t => { const m = BLOCK_MENU.find(x => x.type === t); return `<button type="button" role="menuitemradio" aria-checked="${one === t}" class="ops-type" data-bop="to:${t}" title="${esc(m.label)}"><span aria-hidden="true">${glyph(t)}</span><small>${esc(m.label)}</small></button>`; }).join('')}</div><div class="ops-sep"></div>` : ''}
    ${S.bselMode ? '' : item('select', icon('square-check', { size: 15 }), 'Seleccionar', '')}
    ${item('dup', icon('copy', { size: 15 }), 'Duplicar', 'Ctrl+D')}
    ${item('up', icon('arrow-up', { size: 15 }), 'Mover arriba', 'Alt+↑')}
    ${item('down', icon('arrow-down', { size: 15 }), 'Mover abajo', 'Alt+↓')}
    ${blocks.some(b => INDENTABLE.includes(b.type)) ? `${canIndent(p.blocks, i0, 1) ? item('indent', '→', 'Aumentar sangría', 'Tab') : ''}${blocks.some(b => b.indent) ? item('outdent', '←', 'Reducir sangría', 'Mayús+Tab') : ''}` : ''}
    ${heads ? item('fold', icon('chevron-right', { size: 15 }), blocks[0].collapsed ? 'Desplegar el apartado' : 'Plegar el apartado') : ''}
    <div class="ops-sep"></div>
    ${item('del', icon('trash-2', { size: 15 }), blocks.length > 1 ? `Borrar ${blocks.length} bloques` : 'Borrar', 'Supr', ' danger')}`;
  el.hidden = false;
  const r = anchor.getBoundingClientRect(), w = Math.min(280, innerWidth - 16);
  el.style.width = w + 'px';
  const h = el.offsetHeight;
  el.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  el.style.top = (r.bottom + 4 + h < innerHeight ? r.bottom + 4 : Math.max(8, r.top - h - 4)) + 'px';
  el.querySelector('button')?.focus({ preventScroll: true });
}
export function closeOps() { const el = $('#blkOps'); if (el) el.hidden = true; }
document.addEventListener('pointerdown', e => { if (S.tocOpen && !e.target.closest?.('#pgToc, .pg-tocbtn')) { S.tocOpen = false; updateToc(); } });
document.addEventListener('pointerdown', e => {
  if (S.view !== 'page' || e.target.closest?.('#blkOps, #blkBar, .nb-grip')) return;
  closeOps();
  if (S.bsel && !e.shiftKey && !S.bselMode) clearBlockSel();   // (eligiendo con «Seleccionar», tocar marca o desmarca)
});

/* ---------- Buscar y reemplazar en el apunte (Ctrl+F) ---------- */
export function openFind(withReplace = false) {
  const open = document.querySelector('[data-block-input]');
  const sel = getSelection()?.toString().trim();
  if (open) commitBlockEl(open);
  clearBlockSel();
  S.find = { ...(S.find || { q: '', r: '', i: 0 }), open: true, rep: withReplace || !!S.find?.rep };
  if (sel && !sel.includes('\n') && sel.length < 80) S.find.q = sel;
  let bar = $('#findBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'findBar'; bar.className = 'find-bar'; bar.setAttribute('role', 'search');
    $('.pg-top').after(bar);
  }
  bar.innerHTML = `<div class="find-row"><input id="findQ" type="search" placeholder="Buscar en el apunte" aria-label="Buscar en el apunte" value="${esc(S.find.q)}" autocomplete="off" enterkeyhint="search">
      <span id="findCount" class="find-count muted small" aria-live="polite"></span>
      <button type="button" class="iconbtn" data-act="find-prev" aria-label="Anterior" title="Anterior (Mayús+Enter)">${icon('chevron-up', { size: 18 })}</button>
      <button type="button" class="iconbtn" data-act="find-next" aria-label="Siguiente" title="Siguiente (Enter)">${icon('chevron-down', { size: 18 })}</button>
      <button type="button" class="link find-x" data-act="find-close" title="Cerrar (Esc)">Cerrar</button></div>
    <div class="find-row"><input id="findR" type="text" placeholder="Cambiar por…" aria-label="Cambiar por" value="${esc(S.find.r)}" autocomplete="off">
      <button type="button" class="ghost small-btn" data-act="find-one">Cambiar</button><button type="button" class="ghost small-btn" data-act="find-all">Todos</button></div>`;
  document.body.classList.add('pg-finding');
  bar.hidden = false;
  const inp = $(withReplace && S.find.q ? '#findR' : '#findQ');
  inp.focus(); inp.select();
  runFind();
}
export function closeFind() {
  if (S.find) S.find.open = false;
  const bar = $('#findBar');
  if (bar) bar.remove();
  document.body.classList.remove('pg-finding');
  if (window.CSS?.highlights) { CSS.highlights.delete('find'); CSS.highlights.delete('find-cur'); }
}
// Dónde aparece lo buscado: rangos del texto que se ve (sin las marcas del Markdown)
function findMatches(q) {
  const out = [];
  if (!q) return out;
  for (const nb of document.querySelectorAll('#pgBlocks .nb')) {
    const root = nb.querySelector('.nb-text, .nb-input');
    if (!root || root.matches('textarea')) continue;
    const nodes = [];
    let text = '';
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const n = w.currentNode;
      if (n.parentElement.closest('.mk:not(.on > .mk), .nb-ph, rt')) continue;
      nodes.push({ n, at: text.length });
      text += n.data;
    }
    const start = x => { let j = nodes.length - 1; while (j > 0 && nodes[j].at > x) j--; return [nodes[j].n, x - nodes[j].at]; };
    const end = x => { let j = nodes.length - 1; while (j > 0 && nodes[j].at >= x) j--; return [nodes[j].n, x - nodes[j].at]; };
    let k = 0;
    for (const at of findAll(text, q)) {
      const [sn, so] = start(at), [en, eo] = end(at + q.length);
      const r = document.createRange();
      r.setStart(sn, so); r.setEnd(en, eo);
      out.push({ id: nb.dataset.block, r, k: k++, src: root.classList.contains('md') ? [textOffset(root, sn, so), textOffset(root, en, eo)] : null });
    }
  }
  return out;
}
function runFind(keep = false) {
  const f = S.find;
  if (!f?.open) return;
  f.list = findMatches(f.q);
  if (!keep) f.i = 0;
  f.i = Math.min(f.i, Math.max(0, f.list.length - 1));
  const cnt = $('#findCount');
  if (cnt) cnt.textContent = !f.q ? '' : f.list.length ? `${f.i + 1} de ${f.list.length}` : 'Sin resultados';
  if (window.CSS?.highlights && window.Highlight) {
    CSS.highlights.set('find', new Highlight(...f.list.map(m => m.r)));
    if (f.list[f.i]) CSS.highlights.set('find-cur', new Highlight(f.list[f.i].r)); else CSS.highlights.delete('find-cur');
  }
}
export function gotoFind(dir) {
  const f = S.find;
  if (!f?.list?.length) return;
  f.i = (f.i + dir + f.list.length) % f.list.length;
  const m = f.list[f.i];
  if (revealBlock(m.id)) runFind(true);
  runFind(true);
  const r = f.list[f.i]?.r.getBoundingClientRect();
  if (r && (r.top < 110 || r.bottom > innerHeight - 90)) scrollBy({ top: r.top - innerHeight / 3, behavior: 'smooth' });
}
// Reemplaza en el Markdown del bloque (lo encontrado en un texto con formato, o la misma aparición en una tabla o un código)
function replaceMatch(b, m, rep, q) {
  if (m.src) { b.text = b.text.slice(0, m.src[0]) + rep + b.text.slice(m.src[1]); return true; }
  const at = findAll(b.text, q)[m.k];
  if (at == null) return false;
  b.text = b.text.slice(0, at) + rep + b.text.slice(at + q.length);
  return true;
}
export function replaceFind(all) {
  const f = S.find, p = curPage();
  if (!f?.list?.length) return;
  const list = all ? [...f.list].reverse() : [f.list[f.i]];
  let n = 0;
  for (const m of list) { const b = blockById(m.id); if (b && replaceMatch(b, m, f.r, f.q)) n++; }
  if (!n) return;
  savePageSoon(p);
  redrawBlocks();
  if (all) toast(`${plural(n, 'cambio', 'cambios')} · Ctrl+Z para deshacer`);
}

/* ---------- Índice del apunte (a la derecha en pantallas grandes; si no, en un menú) ---------- */
export function updateToc() {
  const p = curPage(), nav = $('#pgToc'), btn = $('.pg-tocbtn');
  if (!p || !nav) return;
  const heads = p.blocks.filter(b => ['h1', 'h2', 'h3'].includes(b.type) && toPlain(b.text).trim());
  const show = heads.length >= 2;
  if (btn) btn.hidden = !show;
  nav.hidden = !show;
  if (!show) { S.tocOpen = false; nav.innerHTML = ''; return; }
  const min = Math.min(...heads.map(h => +h.type[1]));
  nav.classList.toggle('pop', !!S.tocOpen);
  nav.innerHTML = `<p class="toc-h">En este apunte</p>${heads.map(h => `<a href="#" class="toc-i" style="--lvl:${+h.type[1] - min}" data-toc="${h.id}">${esc(toPlain(h.text))}</a>`).join('')}`;
  tocActive();
}
function tocActive() {
  const nav = $('#pgToc');
  if (!nav || nav.hidden) return;
  let cur = null;
  for (const a of nav.querySelectorAll('[data-toc]')) {
    const el = document.querySelector(`[data-block="${a.dataset.toc}"]`);
    if (el && !el.classList.contains('is-folded') && el.getBoundingClientRect().top < 160) cur = a;
  }
  nav.querySelectorAll('[data-toc]').forEach(a => a.classList.toggle('on', a === (cur || nav.querySelector('[data-toc]'))));
}
addEventListener('scroll', () => { if (S.view === 'page') tocActive(); }, { passive: true });
export function gotoBlock(id) {
  revealBlock(id);
  const el = document.querySelector(`[data-block="${id}"]`);
  if (!el) return;
  scrollTo({ top: el.getBoundingClientRect().top + scrollY - 90, behavior: 'smooth' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}

/* ---------- Enlaces entre apuntes: [[Título]] ---------- */
const findPageByTitle = t => [...S.pages.values()].find(p => sameTitle(p.title || '', t)) || [...S.pages.values()].find(p => sameTitle(pageTitle(p), t));
export function openWiki(title) {
  const [t, sec] = String(title || '').split('#').map(x => x.trim());
  if (!t) return;
  const target = findPageByTitle(t);
  if (target) {
    const h = sec && pageHeads(target).find(x => sameTitle(toPlain(x.text), sec));
    if (h) S.focusBlock = h.id;
    return go('page', { pageId: target.id });
  }
  // Como en Obsidian: si no existe, se crea (en la misma carpeta)
  const here = curPage();
  newPage({ title: t, folder: here ? pageFolder(here) : undefined });
  toast(`Apunte «${t}» creado`);
}
// Al escribir «[[», una lista de apuntes para enlazar
export function wikiCheck(ed) {
  if (!ed?._live) return closeWikiMenu();
  const caret = ed.selectionStart, before = ed.value.slice(0, caret);
  const m = /\[\[([^[\]|\n]{0,60})$/.exec(before);
  if (!m || ed.selectionEnd !== caret) return closeWikiMenu();
  const q = m[1], hash = q.indexOf('#');
  let items;
  if (hash >= 0) {
    // «Apunte#Apartado»: los apartados de ese apunte
    const target = findPageByTitle(q.slice(0, hash).trim()), fs = fold(q.slice(hash + 1).trim());
    items = target ? pageHeads(target).filter(h => !fs || fold(toPlain(h.text)).includes(fs)).slice(0, 8)
      .map(h => ({ title: `${target.title?.trim() || pageTitle(target)}#${toPlain(h.text).trim()}`, label: toPlain(h.text).trim(), icon: target.icon, where: target.title?.trim() || pageTitle(target), head: true })) : [];
  } else {
    const fq = fold(q.trim());
    const pages = [...S.pages.values()].filter(p => p.id !== S.pageId && (!fq || fold(pageTitle(p)).includes(fq)))
      .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''))).slice(0, 8);
    items = pages.map(p => ({ title: p.title?.trim() || pageTitle(p), icon: p.icon, where: pageFolder(p) ? folderPath(S.folders, pageFolder(p)).map(f => f.name).join(' › ') : '' }));
    if (q.trim() && !items.some(x => sameTitle(x.title, q))) items.push({ title: q.trim(), create: true });
  }
  if (!items.length && hash < 0) return closeWikiMenu();
  const same = S.wiki && S.wiki.start === m.index && S.wiki.blockId === ed.dataset.blockInput;
  S.wiki = { blockId: ed.dataset.blockInput, start: m.index, items, i: same ? Math.min(S.wiki.i, items.length - 1) : 0 };
  let el = $('#wikiMenu');
  if (!el) { el = document.createElement('div'); el.id = 'wikiMenu'; el.className = 'blk-menu'; el.setAttribute('role', 'listbox'); el.setAttribute('aria-label', 'Enlazar a un apunte'); document.body.appendChild(el); }
  el.classList.add('sl-menu');
  el.innerHTML = `<p class="sl-h">Enlazar a un apunte</p>${items.map((x, k) => `<button type="button" class="blk-item sl-row" role="option" aria-selected="${k === S.wiki.i}" data-wiki-pick="${k}">
    <span class="bk-ic bk-${x.create ? 'more' : 'write'}" aria-hidden="true">${x.create ? icon('plus', { size: 16 }) : x.icon ? esc(x.icon) : icon(x.head ? 'heading-2' : 'file-text', { size: 16 })}</span>
    <span class="sl-n">${x.create ? `＋ Crear el apunte «${esc(x.title)}»` : `${hlName(x.label || x.title, x.head ? q.slice(hash + 1).trim() : q.trim())}${x.where ? `<small>${esc(x.where)}</small>` : ''}`}</span></button>`).join('')}
    <p class="sl-hint">Escribe <kbd>#</kbd> después del nombre para enlazar un apartado</p>`;
  el.hidden = false;
  const r = getSelection()?.rangeCount ? getSelection().getRangeAt(0).getBoundingClientRect() : ed.getBoundingClientRect();
  const w = Math.min(300, innerWidth - 16), h = Math.min(el.scrollHeight, 340);
  el.style.width = w + 'px';
  el.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  el.style.top = (r.bottom + 6 + h < innerHeight ? r.bottom + 6 : Math.max(8, r.top - h - 6)) + 'px';
}
export function closeWikiMenu() { S.wiki = null; const el = $('#wikiMenu'); if (el) el.hidden = true; }
function pickWiki(k) {
  const w = S.wiki, x = w?.items[k], ed = document.activeElement?._live ? document.activeElement : document.querySelector(`[data-block-input="${w?.blockId}"]`);
  if (!x || !ed) return closeWikiMenu();
  const v = ed.value, caret = ed.selectionStart;
  const end = v.slice(caret, caret + 2) === ']]' ? caret + 2 : v[caret] === ']' ? caret + 1 : caret;
  const link = `[[${x.title}]]`;
  closeWikiMenu();
  liveSet(ed, v.slice(0, w.start) + link + v.slice(end), w.start + link.length);
}
function wikiKey(e) {
  if (!S.wiki || $('#wikiMenu')?.hidden) return false;
  const n = S.wiki.items.length;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    S.wiki.i = (S.wiki.i + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    document.querySelectorAll('#wikiMenu .blk-item').forEach((b, k) => b.setAttribute('aria-selected', String(k === S.wiki.i)));
    return true;
  }
  if (e.key === 'Enter' || e.key === 'Tab') { pickWiki(S.wiki.i); return true; }
  if (e.key === 'Escape') { closeWikiMenu(); return true; }
  return false;
}
document.addEventListener('pointerdown', e => {
  if (e.target.closest?.('#wikiMenu')) { e.preventDefault(); const b = e.target.closest('[data-wiki-pick]'); if (b) pickWiki(+b.dataset.wikiPick); return; }
  if (S.wiki) closeWikiMenu();
});
// Debajo del apunte: los que enlazan a él
function updateLinks() {
  const p = curPage(), box = $('#pgLinks');
  if (!p || !box) return;
  const list = backlinks([...S.pages.values()], p);
  box.hidden = !list.length;
  box.innerHTML = list.length ? `<h3 class="sub-h">Enlazado desde <span class="muted">· ${list.length}</span></h3>
    <ul class="list notes-list">${list.map(o => {
      const b = o.blocks.find(x => /\[\[/.test(x.text) && toPlain(x.text));
      return `<li><button class="deck note-row" data-page="${o.id}"><span class="icon">${o.icon ? esc(o.icon) : icon('file-text', { size: 20 })}</span>
        <span class="info"><span class="dname">${esc(pageTitle(o))}</span>${b ? `<span class="snip">${esc(toPlain(b.text).slice(0, 140))}</span>` : ''}</span></button></li>`;
    }).join('')}</ul>` : '';
}
// Al cambiar el título, los enlaces de otros apuntes que lo nombraban se actualizan
// El título del apunte es un campo: para los lectores de pantalla hay además un título (h1) invisible que lo sigue
document.addEventListener('input', e => { if (e.target.id === 'pgTitle') { const h = $('#pgH1'); if (h) h.textContent = e.target.value.trim() || 'Apunte sin título'; } });
document.addEventListener('focusin', e => { if (e.target.id === 'pgTitle') S.titleBefore = curPage()?.title || ''; });
document.addEventListener('change', e => {
  if (e.target.id !== 'pgTitle') return;
  const from = String(S.titleBefore || '').trim(), to = String(curPage()?.title || '').trim();
  S.titleBefore = to;
  if (!from || !to || sameTitle(from, to) && from === to) return;
  let n = 0;
  for (const o of S.pages.values()) {
    if (o.id === S.pageId) continue;
    let changed = false;
    for (const b of o.blocks || []) { const t = renameLinks(b.text, from, to); if (t !== b.text) { b.text = t; changed = true; } }
    if (changed) { savePageSoon(o); n++; }
  }
  if (n) toast(`Enlaces actualizados en ${plural(n, 'apunte', 'apuntes')}`);
});
// Un bloque pasa a editarse: su texto se cambia por un cuadro de texto
export function editBlock(id, caret = null) {
  if (readOn() || S.sugRev || S.bselMode) return;   // en Leer, tocar el texto no abre el teclado
  if (NO_TEXT.includes(curPage()?.blocks.find(x => x.id === id)?.type)) return;
  if (revealBlock(id)) return editBlock(id, caret);   // dentro de un apartado plegado: se despliega
  if (S.bsel) clearBlockSel();
  const open = document.querySelector('[data-block-input]');
  if (open) commitBlockEl(open);
  const openTbl = document.querySelector('[data-table-ed]');
  if (openTbl && openTbl.dataset.tableEd !== id) commitTable(openTbl.dataset.tableEd);
  if (curPage()?.blocks.find(x => x.id === id)?.type === 'table') return openTbl?.dataset.tableEd === id ? null : editTable(id, typeof caret === 'object' ? caret : null);
  return editBlockRaw(id, caret);
}
const WRITE_TIPS = ['Truco: «Término: definición» da una pregunta', 'Truco: lo que pongas en negrita sale como hueco para completar', 'Truco: «Las fases son:» con unas viñetas debajo da una pregunta', 'Truco: Tab en unas viñetas crea subpuntos (y una pregunta con ellos)', 'Truco: una pregunta con la respuesta debajo se convierte en pregunta'];
export function editBlockRaw(id, caret = null) {
  const b = curPage()?.blocks.find(x => x.id === id);
  const el = document.querySelector(`[data-block="${id}"] .nb-text`);
  if (!b || !el) return;
  // En un párrafo vacío, a veces, un truco para que de lo que se escribe salgan tarjetas
  const tip = WRITE_TIPS[[...b.id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % (WRITE_TIPS.length * 2)];
  const ph = curPage() && isEmptyPage(curPage()) ? 'Escribe aquí' : b.type === 'p' ? (tip && !b.text ? `Escribe algo · ${tip}` : BLOCK_PH + ' · / para más') : PH[b.type] || BLOCK_PH;
  // Texto: el editor con formato (enseña el Markdown donde está el cursor). Código y tablas como texto: un cuadro de texto
  if (el.classList.contains('md')) {
    el.removeAttribute('data-edit-block');
    el.dataset.blockInput = id;
    el.dataset.ph = ph;
    el.setAttribute('aria-label', b.type === 'img' ? 'Pie de foto' : 'Bloque');
    makeLive(el, b.text, caret == null ? null : typeof caret === 'object' ? caret.a : caret, typeof caret === 'object' && caret ? caret.b : undefined);
    histRecord();   // el paso de antes recuerda dónde estaba el cursor
    return;
  }
  el.outerHTML = `<textarea class="nb-input" data-block-input="${id}" rows="1" placeholder="${ph}" aria-label="${b.type === 'img' ? 'Pie de foto' : 'Bloque'}" ${b.type === 'code' ? 'spellcheck="false"' : ''}>${esc(b.text)}</textarea>`;
  const t = document.querySelector(`[data-block-input="${id}"]`);
  autoGrow(t); t.focus();
  const pos = caret == null ? t.value.length : typeof caret === 'object' ? caret.a ?? t.value.length : caret;
  t.setSelectionRange(pos, pos);
  histRecord();
}
// Guarda lo escrito en un bloque y lo vuelve a mostrar con formato
export function commitBlockEl(t) {
  const p = curPage(), b = p?.blocks.find(x => x.id === t.dataset.blockInput);
  if (!b) return;
  // Un párrafo que en realidad es una tabla en Markdown pasa a ser tabla
  if (b.type === 'p' && isTableText(t.value)) { b.type = 'table'; savePageSoon(p); }
  qsHide();
  qsFollow(p, b, t.value);
  if (b.text !== t.value) { b.text = t.value; savePageSoon(p); }
  const wrap = t.closest('.nb');
  if (wrap) repaint(() => { wrap.outerHTML = blockHTML(b, pageCards(p.id).get(b.id)); });
  renumber();
  scheduleSugMarks(300);
}
function renumber() {
  const nums = olNumbers(curPage()?.blocks || []);
  document.querySelectorAll('#pgBlocks .nb-ol').forEach(el => { const x = el.querySelector('.nb-num'); if (x) x.textContent = (nums.get(el.dataset.block) || 1) + '.'; });
}
// Cambia el tipo de un bloque (atajo o menú /) y lo deja editando
export function retypeBlock(b, type, text = '', extra = {}) {
  const p = curPage(), i = p.blocks.indexOf(b);
  closeBlockMenu();
  if (type === 'img') { b.text = ''; savePageSoon(p); redrawBlocks(); return pickImage().then(f => f && addImageBlock(f, b.id)); }
  Object.assign(b, { type, text }, extra);
  if (type === 'table' && !text) b.text = tableToMarkdown(TBL_EMPTY());
  if (type === 'todo' && b.checked == null) b.checked = false;
  if (type === 'callout' && !b.icon) b.icon = '💡';
  savePageSoon(p);
  // Un separador no se escribe: se sigue en un párrafo debajo
  if (type === 'hr') {
    let next = p.blocks[i + 1];
    if (!next || NO_TEXT.includes(next.type)) { next = newBlock(); p.blocks.splice(i + 1, 0, next); }
    return redrawBlocks(next.id, 0);
  }
  redrawBlocks(b.id, type === 'table' ? { r: 'h', c: 0 } : b.text.length);
}
// Las tarjetas de un bloque que desaparece pasan al bloque donde se ha juntado
export function moveCards(fromBlock, toBlock) {
  for (const c of cardList()) if (c.page_id === S.pageId && c.block_id === fromBlock) {
    c.block_id = toBlock;
    api.updateCard(c.id, { block_id: toBlock }).catch(() => {});
  }
}
// Teclas dentro de un bloque: Enter parte, Retroceso al principio junta, flechas saltan de bloque
export function blockKey(e) {
  const t = e.target, p = curPage();
  const i = p.blocks.findIndex(x => x.id === t.dataset.blockInput);
  if (i < 0) return;
  const b = p.blocks[i], at = t.selectionStart, collapsed = at === t.selectionEnd;
  // Menú de bloques abierto (/): las flechas lo recorren, Enter elige, Esc lo cierra
  if (S.blockMenu?.blockId === b.id && !$('#blockMenu')?.hidden) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); return moveBlockMenu(e.key === 'ArrowDown' ? 1 : -1); }
    if (e.key === 'Enter' || e.key === 'Tab') { const it = blockMenuItems()[S.blockMenu.i]; if (it) { e.preventDefault(); countBlockUse(it.type); return retypeBlock(b, it.type); } }
    if (e.key === 'Escape') { e.preventDefault(); return closeBlockMenu(); }
  }
  // Lista de apuntes para enlazar abierta ([[)
  if (wikiKey(e)) { e.preventDefault(); return; }
  // «a >> b» con el aviso a la vista: Enter crea la pregunta, Esc lo deja como texto
  if ($('#qsHint') && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); qsCreate(t); return; }
  if ($('#qsHint') && e.key === 'Escape') { e.preventDefault(); qsSkip(b.id); return; }
  const mod = e.ctrlKey || e.metaKey;
  // Alt+↑/↓ (o Ctrl+Mayús+↑/↓): mover el bloque
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && (e.altKey || (mod && e.shiftKey))) {
    e.preventDefault();
    b.text = t.value;
    const caret = { a: at, b: t.selectionEnd };
    if (moveSel([b.id], e.key === 'ArrowUp' ? -1 : 1)) redrawBlocks(b.id, caret);
    return;
  }
  // Ctrl+D: duplicar el bloque
  if (mod && !e.shiftKey && e.key.toLowerCase() === 'd') {
    e.preventDefault();
    b.text = t.value;
    const [copy] = duplicateBlocks([b.id]);
    if (copy) redrawBlocks(copy.id, { a: at, b: t.selectionEnd });
    return;
  }
  // Tab / Mayús+Tab: sangría (en listas, casillas y párrafos)
  if (e.key === 'Tab' && b.type !== 'code' && b.type !== 'table') {
    e.preventDefault();
    b.text = t.value;
    if (indentBlocks([b.id], e.shiftKey ? -1 : 1)) redrawBlocks(b.id, { a: at, b: t.selectionEnd });
    return;
  }
  // En el código, Enter es un salto de línea y Tab mete dos espacios; Enter en una línea vacía al final (o Ctrl+Enter) sale
  if (b.type === 'code') {
    if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); t.setRangeText('  ', at, t.selectionEnd, 'end'); autoGrow(t); return; }
    if (e.key === 'Enter' && !e.isComposing) {
      const out = e.ctrlKey || e.metaKey || (collapsed && at === t.value.length && t.value.endsWith('\n'));
      if (!out) return;
      e.preventDefault();
      b.text = t.value.replace(/\n$/, '');
      const next = newBlock();
      p.blocks.splice(i + 1, 0, next);
      savePageSoon(p);
      return redrawBlocks(next.id, 0);
    }
  }
  // En una tabla, Enter es una fila nueva; Enter en una línea vacía al final (o Ctrl+Enter) sale de ella
  if (b.type === 'table' && e.key === 'Enter' && !e.isComposing) {
    const lineStart = t.value.lastIndexOf('\n', at - 1) + 1;
    const emptyLast = collapsed && at === t.value.length && !t.value.slice(lineStart).trim();
    if (!emptyLast && !e.ctrlKey && !e.metaKey) {
      // Fila nueva con tantas celdas como la cabecera
      const cols = parseTable(t.value)?.head.length || 0;
      if (cols && collapsed && at === t.value.length) {
        e.preventDefault();
        t.value += `\n|${'  |'.repeat(cols)}`;
        t.setSelectionRange(t.value.length - cols * 3 + 1, t.value.length - cols * 3 + 1);
        autoGrow(t);
      }
      return;
    }
    e.preventDefault();
    b.text = t.value.replace(/\n\s*$/, '');
    const next = newBlock();
    p.blocks.splice(i + 1, 0, next);
    savePageSoon(p);
    return redrawBlocks(next.id, 0);
  }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    b.text = t.value;
    // Enter en un punto vacío: si tiene sangría, sube un nivel; si no, fin de la lista
    if (['li', 'ol', 'todo'].includes(b.type) && !b.text.trim()) {
      if (b.indent) indentBlocks([b.id], -1); else { b.type = 'p'; savePageSoon(p); }
      return redrawBlocks(b.id, 0);
    }
    // Al final de un título plegado: el bloque nuevo va detrás de todo su apartado
    if (b.collapsed && at === b.text.length && ['h1', 'h2', 'h3'].includes(b.type)) {
      const next = newBlock();
      p.blocks.splice(unitOf(p.blocks, i)[1] + 1, 0, next);
      savePageSoon(p);
      return redrawBlocks(next.id, 0);
    }
    const [cur, next] = splitBlock(b, at);
    p.blocks.splice(i, 1, cur, next);
    savePageSoon(p);
    return redrawBlocks(next.id, 0);
  }
  if (e.key === 'Backspace' && collapsed && at === 0) {
    if (b.type === 'img') return;   // el pie de una imagen no se junta con nada (la imagen se quita con su botón)
    // Detrás de una imagen: un párrafo vacío desaparece; si tiene texto, se queda como está
    if (i > 0 && p.blocks[i - 1].type === 'img') {
      if (t.value.trim()) return;
      e.preventDefault();
      p.blocks.splice(i, 1); moveCards(b.id, p.blocks[i - 1].id); savePageSoon(p);
      return redrawBlocks(p.blocks[i - 1].id);
    }
    // Detrás de un separador: Retroceso lo quita
    if (i > 0 && p.blocks[i - 1].type === 'hr') { e.preventDefault(); b.text = t.value; p.blocks.splice(i - 1, 1); savePageSoon(p); return redrawBlocks(b.id, 0); }
    if ((b.type === 'table' || b.type === 'code') && t.value.trim()) return;   // en una tabla o un código con contenido, no hace nada especial
    // Con sangría, primero se quita un nivel
    if (b.indent) { e.preventDefault(); b.text = t.value; indentBlocks([b.id], -1); return redrawBlocks(b.id, 0); }
    if (b.type !== 'p') { e.preventDefault(); b.text = t.value; b.type = 'p'; savePageSoon(p); return redrawBlocks(b.id, 0); }
    if (i > 0) {
      e.preventDefault();
      b.text = t.value;
      const { block, caret } = mergeBlocks(p.blocks[i - 1], b);
      p.blocks.splice(i - 1, 2, block);
      moveCards(b.id, block.id);
      savePageSoon(p);
      return redrawBlocks(block.id, caret);
    }
  }
  // Las flechas se saltan los separadores y lo plegado
  const hid = hiddenIds(p.blocks);
  const near = (dir) => { for (let j = i + dir; j >= 0 && j < p.blocks.length; j += dir) if (!NO_TEXT.includes(p.blocks[j].type) && !hid.has(p.blocks[j].id)) return p.blocks[j]; return null; };
  if (e.key === 'ArrowUp' && collapsed && at === 0 && near(-1)) { e.preventDefault(); return editBlock(near(-1).id); }
  if (e.key === 'ArrowDown' && collapsed && at === t.value.length && near(1)) { e.preventDefault(); return editBlock(near(1).id, 0); }
  // Ctrl+A con todo el bloque ya seleccionado (o vacío): se seleccionan todos los bloques
  if (mod && e.key.toLowerCase() === 'a' && at === 0 && t.selectionEnd === t.value.length) {
    e.preventDefault(); t.blur(); getSelection()?.removeAllRanges(); setBlockSel(visibleIds()); return;
  }
  // Esc: deja de escribir y el bloque queda seleccionado (para moverlo, borrarlo, convertirlo…)
  if (e.key === 'Escape') { e.preventDefault(); t.blur(); getSelection()?.removeAllRanges(); setBlockSel([b.id]); }
}
// Lo seleccionado en la página (para crear una tarjeta): { blockId, text, at }
function readPageSelection() {
  const a = document.activeElement;
  if (a?.matches?.('[data-block-input]')) {
    const x = a.selectionStart, y = a.selectionEnd;
    return y > x ? { blockId: a.dataset.blockInput, text: a.value.slice(x, y), at: x, end: y, live: !!a._live } : null;
  }
  const sel = getSelection(), txt = sel?.toString() || '';
  const node = sel?.anchorNode;
  const nb = node && (node.nodeType === 1 ? node : node.parentElement)?.closest?.('#pgBlocks .nb');
  if (!txt.trim() || !nb) return null;
  // En un bloque de texto sin editar, las posiciones en su Markdown (para darle formato)
  const md = nb.querySelector('.nb-text.md'), o = md && selOffsets(md);
  if (o && o.b > o.a) {
    const b = curPage()?.blocks.find(x => x.id === nb.dataset.block);
    if (b) return { blockId: b.id, text: b.text.slice(o.a, o.b), at: o.a, end: o.b };
  }
  return { blockId: nb.dataset.block, text: txt, at: -1 };
}
document.addEventListener('selectionchange', () => {
  if (S.view !== 'page') return;
  if (S.wiki && document.activeElement?._live) wikiCheck(document.activeElement);
  S.pageSel = readPageSelection();
  const bar = $('#selBar');
  if (!bar) return;
  bar.hidden = !S.pageSel;
  if (!S.pageSel) { closeFmtPanel(); return; }
  bar.classList.toggle('editing', !!document.activeElement?._live);
  const tb = bar.querySelector('.sb-type'), kb = kindOf(curPage()?.blocks.find(x => x.id === S.pageSel.blockId)?.type || 'p');
  if (tb) { tb.innerHTML = `${icon(kb.icon, { size: 16 })}<span>${esc(kb.name)}</span>${icon('chevron-down', { size: 14 })}`; tb.setAttribute('aria-label', `Tipo de bloque: ${kb.name}`); }
  // Los botones de formato, solo en texto (no en un código o una tabla escrita como texto)
  const b = curPage()?.blocks.find(x => x.id === S.pageSel.blockId);
  const canFmt = S.pageSel.end != null && b && !['code', 'table'].includes(b.type);
  bar.querySelector('.fmt-btns').hidden = !canFmt;
  if (canFmt) {
    const on = marksAt(b.id === document.activeElement?.dataset?.blockInput ? document.activeElement.value : b.text, S.pageSel.at, S.pageSel.end);
    document.querySelectorAll('#selBar .fmt[data-nfmt], #fmtPanel .fp-b').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.nfmt !== 'color' && !!on[x.dataset.nfmt])));
  }
  placeSelBar();
});
// La barra, encima de lo seleccionado (en el móvil, abajo, donde no la tapa el menú del sistema)
function placeSelBar() {
  const bar = $('#selBar'), sel = getSelection();
  if (!bar || bar.hidden) return;
  const r = sel?.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null;
  const float = innerWidth >= 700 && r && (r.width || r.height);
  bar.classList.toggle('float', !!float);
  if (!float) { bar.style.left = bar.style.top = ''; placeOnKeyboard(); return; }
  const w = bar.offsetWidth, h = bar.offsetHeight;
  const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  const top = r.top - h - 10 > 56 ? r.top - h - 10 : r.bottom + 10;
  bar.style.left = `${left}px`; bar.style.top = `${top}px`;
  placeFmtPanel();
}
addEventListener('scroll', () => { if (S.view === 'page') placeSelBar(); }, { passive: true });
// En el móvil, justo encima del teclado. Si el navegador no dice dónde está el teclado, se queda abajo fija
function placeOnKeyboard() {
  const bar = $('#selBar');
  if (!bar) return;
  let kb = 0;
  try { const v = window.visualViewport; if (v) kb = Math.max(0, Math.round(innerHeight - v.height - v.offsetTop)); } catch { kb = 0; }
  bar.classList.toggle('on-kb', kb > 40);
  document.documentElement.style.setProperty('--kb', `${kb > 40 ? kb : 0}px`);
}
try {
  const onVV = () => { if (S.view === 'page' && !$('#selBar')?.hidden) placeSelBar(); };
  window.visualViewport?.addEventListener('resize', onVV);
  window.visualViewport?.addEventListener('scroll', onVV);
} catch { /* sin visualViewport: la barra se queda abajo */ }
// (los nombres de antes: el «…» y la «A» abren el panel de formato)
export const toggleFmtMore = () => toggleFmtPanel();
export const toggleColorMenu = () => toggleFmtPanel();
const closeFmtMore = closeFmtPanel, closeColorMenu = closeFmtPanel;
const placeColorMenu = () => placeFmtPanel();
// Negrita, cursiva, color… a lo seleccionado. Se escribe en Markdown: si el bloque se está editando, se ven las marcas
export function formatSelection(kind, color = '') {
  const sel = S.pageSel || readPageSelection(), p = curPage();
  const ed = document.activeElement?._live ? document.activeElement : null;
  const id = ed?.dataset.blockInput || sel?.blockId;
  const b = p?.blocks.find(x => x.id === id);
  if (!b || ['code', 'table'].includes(b.type)) return;
  if (kind === 'color') rememberColor(color);
  closeFmtPanel();
  const mark = (src, x, y) => { const sp = specialFormat(kind, src, x, y); return sp === undefined ? toggleMark(src, x, y, kind, color) : sp; };
  if (ed) {
    const r = mark(ed.value, ed.selectionStart, ed.selectionEnd);
    if (!r) return;
    liveSet(ed, r.text, r.a, r.b);
    if (kind === 'wiki') wikiCheck(ed);
    addFootnote();
    return;
  }
  if (!sel || sel.end == null) return;
  const r = mark(b.text, sel.at, sel.end);
  if (!r) return;
  b.text = r.text;
  savePageSoon(p);
  // Se abre el bloque con lo formateado seleccionado: así se ven las marcas que se han puesto
  editBlock(b.id, { a: r.a, b: r.b });
}
// Atajos de teclado del formato (en un bloque que se está editando)
const FMT_KEYS = { b: 'b', i: 'i', u: 'u', e: 'code' };
document.addEventListener('keydown', e => {
  const t = e.target;
  if (!t?._live || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  let kind = !e.shiftKey ? FMT_KEYS[k] : k === 's' || k === 'x' ? 's' : k === 'h' ? 'bg' : null;
  if (!kind) return;
  e.preventDefault();
  e.stopPropagation();
  S.pageSel = readPageSelection();
  formatSelection(kind, kind === 'bg' ? 'yellow' : '');
}, true);
// Lo escrito pasa al apunte en cuanto se escribe (para deshacer paso a paso y guardar sin salir del bloque)
export function syncBlock(t, kind = 'cmd') {
  const p = curPage(), b = p?.blocks.find(x => x.id === t.dataset.blockInput);
  if (!b || b.text === t.value) return;
  if (t.value.trim() && $('#pgStart')) { $('#pgStart').remove(); $('.pg-adds')?.removeAttribute('hidden'); }
  b.text = t.value;
  histRecord(kind);
  savePageSoon(p);
  scheduleSugMarks(900);
}
// Cambios del editor que no son «input» (formato, pegar, Mayús+Enter, deshacer del propio editor…)
document.addEventListener('live-change', e => { if (S.view === 'page' && e.target.dataset?.blockInput) { syncBlock(e.target); wikiCheck(e.target); } });
// Teclas de todo el apunte: deshacer/rehacer, buscar, y las de los bloques seleccionados
document.addEventListener('keydown', e => {
  if (S.view !== 'page' || !$('#sheet').hidden) return;
  const t = e.target, mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  const inPage = t === document.body || !!t.closest?.('#pgBlocks');
  // El título, el buscador y otros campos se quedan con sus teclas de siempre
  const field = !inPage && t.matches?.('input, textarea, select, [contenteditable]');
  if (mod && !e.altKey && (k === 'z' || k === 'y') && !field) { e.preventDefault(); e.stopPropagation(); return histTravel(k === 'y' || e.shiftKey ? 1 : -1); }
  if (mod && !e.altKey && !e.shiftKey && (k === 'f' || k === 'h')) { e.preventDefault(); e.stopPropagation(); return openFind(k === 'h'); }
  if (t.id === 'findQ' || t.id === 'findR') {
    if (e.key === 'Escape') { e.preventDefault(); closeFind(); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (t.id === 'findR') replaceFind(false); else gotoFind(e.shiftKey ? -1 : 1); }
    return;
  }
  if (e.key === 'Escape' && S.tocOpen) { S.tocOpen = false; updateToc(); return; }
  if (S.bsel && !field && !t.closest?.('#blkOps') && blockSelKey(e)) { e.preventDefault(); e.stopPropagation(); }
  if (e.key === 'Escape' && !$('#blkOps')?.hidden) closeOps();
}, true);
document.addEventListener('input', e => {
  if (e.target.id === 'findQ') { S.find.q = e.target.value; runFind(); }
  if (e.target.id === 'findR') S.find.r = e.target.value;
});
// Que pulsar la barra no quite la selección ni cierre el bloque que se está editando
const KEEP_SEL = '#selBar, #fmtPanel, #cvPanel, .tbl-tools, .pg-hist, .nb-fold';
document.addEventListener('pointerdown', e => {
  if (e.target.closest?.(KEEP_SEL)) e.preventDefault();
  else { closeColorMenu(); closeFmtMore(); if (S.convert && $('#cvPanel.is-drop')) closeConvert(false); }
});
// (algunos navegadores mueven el foco en el mousedown aunque se cancele el pointerdown)
document.addEventListener('mousedown', e => { if (e.target.closest?.(KEEP_SEL)) e.preventDefault(); });
// Al salir de la cuadrícula (a otra parte de la página), la tabla se guarda y se ve con formato
document.addEventListener('focusout', e => {
  const ed = e.target.closest?.('[data-table-ed]');
  if (!ed || repainting) return;
  setTimeout(() => { if (ed.isConnected && !ed.contains(document.activeElement)) commitTable(ed.dataset.tableEd); }, 0);
});
document.addEventListener('focusin', e => { if (e.target.matches?.('.tc')) { S.tblFocus = { r: e.target.dataset.r, c: +e.target.dataset.c }; placeTblHandles(e.target.parentElement); autoGrow(e.target); const a = $('#tblAlign'); if (a) a.title = `Alinear la columna donde estás (ahora: ${{ '': 'izquierda', left: 'izquierda', center: 'centrada', right: 'derecha' }[tblAlign.get(e.target.closest('[data-table-ed]').dataset.tableEd)?.[S.tblFocus.c] || '']})`; } });
document.addEventListener('focusout', e => { if (!repainting && e.target.matches?.('[data-block-input]') && e.target.isConnected) commitBlockEl(e.target); });
document.addEventListener('paste', e => {
  const t = e.target;
  if (t.matches?.('.tc')) return tablePaste(e);
  // Una imagen pegada: en un campo del editor, dentro del campo; en unos apuntes, como bloque nuevo
  const img = imageFile(e.clipboardData);
  if (img && document.querySelector('.ef-occ') && !t.matches?.('.ef-input')) { e.preventDefault(); return occSetImage(img); }
  if (img && t.matches?.('.ef-input')) { e.preventDefault(); return imageIntoField(t, img); }
  const ed = t.closest?.('[data-block-input]');
  if (img && S.view === 'page' && !t.closest?.('.sheet')) { e.preventDefault(); return addImageBlock(img, ed?.dataset.blockInput); }
  if (!ed) return;
  const text = (e.clipboardData?.getData('text/plain') || '').replace(/\r\n?/g, '\n');
  const p = curPage(), i = p.blocks.findIndex(x => x.id === ed.dataset.blockInput), b = p.blocks[i];
  if (!b || b.type === 'code' || b.type === 'table') return;   // en un código o una tabla como texto, tal cual
  // Con formato (Word, Google Docs, una web…): bloques con su negrita, colores, listas, tablas…
  const html = e.clipboardData?.getData('text/html') || '';
  let blocks = html ? htmlToBlocks(html) : null;
  if (!blocks) {
    if (!text.includes('\n')) {
      if (!ed._live) return;
      e.preventDefault();
      ed.setRangeText(text, ed.selectionStart, ed.selectionEnd, 'end');
      return;
    }
    // Varias líneas pegadas: se convierten en bloques (títulos, listas y párrafos), con «Etiqueta:» en negrita;
    // en un apunte aún vacío y sin título, la primera línea corta y sin punto es el título
    const empty = !p.title?.trim() && p.blocks.every(x => !String(x.text || '').trim());
    if (empty) {
      const pp = plainTextToPage(text);
      if (pp.title) { p.title = pp.title; const t = $('#pgTitle'); if (t) { t.value = pp.title; t.dispatchEvent(new Event('input', { bubbles: true })); } }
      blocks = pp.blocks;
    } else blocks = boldLabels(textToBlocks(text));
  }
  if (!blocks.length) return;
  e.preventDefault();
  // Imágenes copiadas de los propios apuntes: vuelven a ser bloques de imagen
  blocks = blocks.map(x => { const m = x.type === 'p' && /^!\[([^\]\n]*)\]\(img:([\w-]{4,64})\)$/.exec(x.text.trim()); return m ? imageBlock(m[2], m[1]) : x; })
    .filter(x => x.type !== 'img' || x.src);   // imágenes incrustadas en lo pegado: así no se pueden traer
  // Un solo párrafo: dentro del bloque, donde está el cursor
  if (blocks.length === 1 && blocks[0].type === 'p') {
    // Con los espacios de los bordes de lo copiado («palabra » + lo que sigue)
    const lead = /^[ \t]*/.exec(text)[0], trail = /[ \t]*$/.exec(text)[0];
    ed.setRangeText(lead + blocks[0].text + trail, ed.selectionStart, ed.selectionEnd, 'end');
    return;
  }
  // Varios bloques: lo de antes del cursor se queda en este bloque, lo pegado detrás y lo de después al final
  const before = ed.value.slice(0, ed.selectionStart), after = ed.value.slice(ed.selectionEnd);
  let insert = blocks;
  if (!before.trim() && b.type === 'p') { const { id, ...first } = blocks[0]; Object.assign(b, first); insert = blocks.slice(1); }
  else b.text = before;
  let last = insert.length ? insert[insert.length - 1] : b;
  if (['hr', 'table', 'code', 'img'].includes(last.type)) { last = newBlock(); insert.push(last); }
  p.blocks.splice(i + 1, 0, ...insert);
  const caret = last.text.length;
  last.text += after;
  savePageSoon(p);
  redrawBlocks(last.id, caret);
});
/* ---------- Menú de bloques (/ o «+ Bloque») ---------- */
const GLYPH = { p: 'Aa', h1: 'H1', h2: 'H2', h3: 'H3', li: '•', ol: '1.', todo: '☐', quote: '❝', callout: '', code: '{ }', table: '▦', hr: '—' };
export const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// El dibujo de cada tipo de bloque en los menús (imagen y destacado, con iconos de la app)
const glyph = t => (t === 'img' ? icon('image', { size: 16 }) : t === 'callout' ? icon('lightbulb', { size: 16 }) : esc(GLYPH[t]));
const MD = { h1: '#', h2: '##', h3: '###', li: '-', ol: '1.', todo: '[ ]', quote: '>', code: '```', hr: '---' };
const USE_KEY = 'flaski-bloques-uso';
const usage = () => { try { return JSON.parse(localStorage.getItem(USE_KEY) || '{}'); } catch { return {}; } };
export function countBlockUse(type) { const u = usage(); u[type] = (u[type] || 0) + 1; try { localStorage.setItem(USE_KEY, JSON.stringify(u)); } catch { /* sin almacenamiento */ } }
// Los tipos en el orden en que salen (con «Los que más usas» delante si no se filtra): [{ type, sec }]
function blockMenuItems() {
  const q = fold(S.blockMenu?.q || '');
  const keysOf = t => { const m = BLOCK_MENU.find(x => x.type === t); return `${kindOf(t).name} ${m?.label || ''} ${m?.keys || ''}`; };
  const all = KINDS.filter(k => BLOCK_MENU.some(m => m.type === k.type));
  // Filtrando: primero los nombres que empiezan por lo escrito («/ta» → Tabla); si no hay, lo que lo lleve en sus palabras
  if (q) {
    const starts = all.filter(k => fold(k.name).split(/\s+/).some(w => w.startsWith(q)));
    return (starts.length ? starts : all.filter(k => fold(keysOf(k.type)).includes(q))).map(k => ({ type: k.type, sec: '' }));
  }
  const u = usage(), top = Object.keys(u).filter(t => all.some(k => k.type === t)).sort((a, b) => u[b] - u[a]).slice(0, 4);
  const fav = (top.length ? top : ['p', 'h2', 'li', 'todo']).map(t => ({ type: t, sec: 'Los que más usas' }));
  return [...fav, ...GROUPS.flatMap(g => all.filter(k => k.group === g.id).map(k => ({ type: k.type, sec: g.name })))];
}
// El nombre con las letras que coinciden con lo escrito, en negrita
function hlName(name, q) {
  const f = fold(q || '');
  const i = f ? fold(name).indexOf(f) : -1;
  return i < 0 ? esc(name) : `${esc(name.slice(0, i))}<b>${esc(name.slice(i, i + f.length))}</b>${esc(name.slice(i + f.length))}`;
}
// mode: 'slash' (cambia el bloque donde se escribe «/») · 'append' (añade uno al final)
export function openBlockMenu({ mode, blockId = null, q = '', anchor }) {
  const same = S.blockMenu && S.blockMenu.mode === mode && S.blockMenu.blockId === blockId;
  S.blockMenu = { mode, blockId, q, i: same && S.blockMenu.q === q ? S.blockMenu.i : 0 };
  let el = $('#blockMenu');
  if (!el) { el = document.createElement('div'); el.id = 'blockMenu'; el.className = 'blk-menu'; el.setAttribute('role', 'listbox'); el.setAttribute('aria-label', 'Tipos de bloque'); document.body.appendChild(el); }
  const items = blockMenuItems();
  if (!items.length) { el.hidden = true; return; }
  S.blockMenu.i = Math.min(S.blockMenu.i, items.length - 1);
  el.classList.add('sl-menu');
  let sec = null;
  el.innerHTML = items.map((it, k) => {
    const kd = kindOf(it.type), h = it.sec !== sec ? (sec = it.sec, it.sec ? `<p class="sl-h">${esc(it.sec)}</p>` : '') : '';
    return `${h}<button type="button" class="blk-item sl-row" role="option" aria-selected="${k === S.blockMenu.i}" data-block-type="${it.type}">${kindTile(kd, 16)}
      <span class="sl-n">${hlName(kd.name, S.blockMenu.q)}</span>${MD[it.type] ? `<kbd>${esc(MD[it.type])}</kbd>` : ''}</button>`;
  }).join('');
  el.hidden = false;
  // En el móvil con el teclado abierto: una tarjeta encima de la barra del teclado (sin tapar la línea donde escribes).
  // Si no, debajo de donde se escribe; si no cabe, encima
  const onKb = document.body.classList.contains('pg-typing');
  el.classList.toggle('on-kb', onKb);
  if (onKb) { el.style.left = el.style.top = el.style.width = ''; }
  else {
    const r = anchor.getBoundingClientRect(), h = Math.min(el.scrollHeight, 340), w = Math.min(320, innerWidth - 16);
    el.style.width = w + 'px';
    el.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
    el.style.top = (r.bottom + 6 + h < innerHeight ? r.bottom + 6 : Math.max(8, r.top - h - 6)) + 'px';
  }
  el.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}
function moveBlockMenu(d) {
  const n = blockMenuItems().length;
  if (!n) return;
  S.blockMenu.i = (S.blockMenu.i + d + n) % n;
  document.querySelectorAll('#blockMenu .blk-item').forEach((b, k) => b.setAttribute('aria-selected', String(k === S.blockMenu.i)));
  $('#blockMenu [aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}
export function closeBlockMenu() { S.blockMenu = null; const el = $('#blockMenu'); if (el) el.hidden = true; }
// Elegir un tipo en el menú
export function chooseBlockType(type) {
  const p = curPage(), m = S.blockMenu;
  if (!p || !m) return;
  countBlockUse(type);
  if (m.mode === 'slash') { const b = p.blocks.find(x => x.id === m.blockId); if (b) retypeBlock(b, type); return; }
  // Al final: se aprovecha el último bloque si es un párrafo vacío
  const open = document.querySelector('[data-block-input]');
  if (open) commitBlockEl(open);
  let b = p.blocks[p.blocks.length - 1];
  if (!b || b.type !== 'p' || b.text.trim()) { b = newBlock(); p.blocks.push(b); }
  retypeBlock(b, type);
}
document.addEventListener('pointerdown', e => {
  if (e.target.closest?.('#blockMenu')) { e.preventDefault(); return; }
  if (S.blockMenu && !e.target.closest?.('[data-act="block-menu"]')) closeBlockMenu();
});
document.addEventListener('focusout', e => { if (S.blockMenu?.mode === 'slash' && e.target.matches?.('[data-block-input]')) setTimeout(() => { if (!document.activeElement?.matches?.('[data-block-input]')) closeBlockMenu(); }, 0); });

// Añade una imagen a los apuntes: detrás del bloque indicado (o al final; si el último está vacío, en su lugar)
export async function addImageBlock(file, afterId = null) {
  const p = curPage();
  if (!p) return;
  const open = document.querySelector('[data-block-input]');
  if (open) commitBlockEl(open);
  const id = await saveImage(file);
  if (!id || curPage() !== p) return;
  const blk = imageBlock(id);
  const i = afterId ? p.blocks.findIndex(x => x.id === afterId) : -1;
  const last = p.blocks[p.blocks.length - 1];
  if (i >= 0) {
    const b = p.blocks[i];
    if (!b.text.trim() && b.type === 'p') p.blocks.splice(i, 1, blk); else p.blocks.splice(i + 1, 0, blk);
  } else if (last && !last.text.trim() && last.type === 'p') p.blocks.splice(p.blocks.length - 1, 1, blk);
  else p.blocks.push(blk);
  // Siempre queda un párrafo detrás para seguir escribiendo
  const j = p.blocks.indexOf(blk);
  if (j === p.blocks.length - 1) p.blocks.push(newBlock());
  savePageSoon(p);
  redrawBlocks();
}
export function removeImageBlock(id) {
  const p = curPage(), i = p?.blocks.findIndex(x => x.id === id);
  if (!p || i < 0) return;
  const b = p.blocks[i];
  const next = p.blocks[i + 1] || p.blocks[i - 1];
  if (next) moveCards(id, next.id);
  p.blocks.splice(i, 1);
  if (!p.blocks.length) p.blocks.push(newBlock());
  savePageSoon(p);
  redrawBlocks();
  toast(`${b.type === 'hr' ? 'Separador quitado' : 'Imagen quitada'}`);
}
// Arrastrar una imagen a los apuntes
document.addEventListener('dragover', e => { if (S.view === 'page' && [...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
document.addEventListener('drop', e => {
  if (S.view !== 'page') return;
  const f = imageFile(e.dataTransfer);
  if (!f) return;
  e.preventDefault();
  addImageBlock(f, e.target.closest?.('[data-block]')?.dataset.block || null);
});
export function newPage({ title = '', blocks = null, folder } = {}) {
  if (S.pagesMissing) return toast('Primero ejecuta supabase/schema.sql en Supabase (lo explica la pantalla de Apuntes)');
  const deckId = S.view === 'deck' ? S.deckId : null;
  // Se crea en la carpeta que estás viendo (en la Biblioteca o en una lista)
  const folderId = folder !== undefined ? folder : S.view === 'decks' ? S.folderId : S.view === 'deck' ? S.decks.get(S.deckId)?.folder_id || null : null;
  const p = { id: api.newId(), owner: S.uid, title, icon: '', deck_id: deckId, folder_id: folderId, tags: [], blocks: blocks?.length ? blocks : [newBlock()] };
  S.pages.set(p.id, p);
  savePageSoon(p, 0);
  go('page', { pageId: p.id });
  if (title || blocks?.length) return p;
  setTimeout(() => $('#pgTitle')?.focus(), 30);
  return p;
}
// Lee un PDF y lo convierte en bloques (las páginas escaneadas, como imágenes ya guardadas)
export async function readPdfFile(file, status = () => {}) {
  const r = await readPdf(new Uint8Array(await file.arrayBuffer()), { onPage: (i, n) => status(`Leyendo la página ${i} de ${n}…`) });
  const { blocks: raw, title } = pdfToBlocks(r.pages, { newBlock });
  const scanned = raw.filter(b => b.type === 'img').length;
  for (const b of raw) {
    if (b.type !== 'img') continue;
    const blob = r.pages[b.image]?.image;
    delete b.image;
    if (blob) { const id = newImageId(); await storeImage(id, blob, blob.type || 'image/jpeg'); b.src = id; }
  }
  const blocks = raw.filter(b => b.type !== 'img' || b.src);
  if (!blocks.length) throw new Error('No se ha encontrado nada que convertir en este PDF.');
  flushUploads();
  return { r, blocks, title: title || r.title || '', scanned };
}
// Un PDF → un apunte: títulos, párrafos y listas; las páginas escaneadas, como imágenes
export async function importPdf(file) {
  const target = curPage();
  if (!target) return;
  openSheet(`<h2 class="sheet-hand">Importar PDF</h2><p class="muted" role="status" id="pdfStatus">Abriendo «${esc(file.name)}»…</p>`);
  const status = t => { const el = $('#pdfStatus'); if (el) el.textContent = t; };
  try {
    const { r, blocks, title, scanned } = await readPdfFile(file, status);
    const open = document.querySelector('[data-block-input]');
    if (open) commitBlockEl(open);
    const empty = !target.blocks.some(b => b.text.trim() || b.type === 'img' || b.type === 'hr');
    if (empty) target.blocks = blocks;
    // Añadido a un apunte que ya tiene contenido: el título del PDF encabeza lo añadido
    else target.blocks.push(...(title ? [newBlock('h1', title)] : []), ...blocks);
    if (!String(target.title || '').trim()) target.title = title || file.name.replace(/\.pdf$/i, '').replace(/[-_]+/g, ' ').trim();
    savePageSoon(target, 0);
    closeSheet();
    if (S.view === 'page' && S.pageId === target.id) {
      renderPage();
      if (!empty) document.querySelector(`[data-block="${blocks[0].id}"]`)?.scrollIntoView({ block: 'start' });
      if (suggestFor(target, target.deck_id || '').length) openSuggestions();
    }
    toast(scanned === r.pages.length ? 'El PDF está escaneado: sus páginas se han guardado como imágenes'
      : `${empty ? 'Apunte creado' : 'Añadido al apunte'} a partir de ${plural(r.pages.length, 'página', 'páginas')}${r.truncated ? ` (de ${r.total}: solo se importan las ${r.pages.length} primeras)` : ''}`);
  } catch (e) {
    console.error(e);
    const msg = e?.name === 'PasswordException' ? 'El PDF está protegido con contraseña. Quítasela y vuelve a intentarlo.'
      : e?.name === 'InvalidPDFException' ? 'El archivo no es un PDF válido.' : e?.message || 'No se ha podido leer el PDF.';
    openSheet(`<h2>No se ha podido importar</h2><p>${esc(msg)}</p><div class="btnrow"><span class="spacer"></span><button class="primary" data-act="close-sheet">Cerrar</button></div>`);
  }
}
/* ---------- Exportar e importar apuntes en otros formatos ---------- */
const bytesOf = async blob => new Uint8Array(await blob.arrayBuffer());
function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const EXT_OF = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif', 'image/bmp': 'bmp' };
// Una imagen para meterla en otro formato. Word solo entiende PNG y JPEG: las demás se convierten
async function exportImage(id, { wordSafe = false } = {}) {
  let blob = await imageBlob(id);
  if (!blob) return null;
  let w = 0, h = 0;
  try {
    const bmp = await createImageBitmap(blob);
    w = bmp.width; h = bmp.height;
    if (wordSafe && !['image/png', 'image/jpeg'].includes(blob.type)) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(bmp, 0, 0);
      blob = await new Promise(ok => c.toBlob(ok, 'image/png')) || blob;
    }
    bmp.close?.();
  } catch { if (wordSafe && !['image/png', 'image/jpeg'].includes(blob.type)) return null; }
  return { blob, bytes: await bytesOf(blob), ext: EXT_OF[blob.type] || 'png', w, h };
}
const toDataUrl = blob => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(null); r.readAsDataURL(blob); });
export function exportSheet() {
  const p = curPage();
  const opt = (fmt, ic, title, sub) => `<li><button class="row-link" data-export="${fmt}">${icon(ic, { size: 20 })}<span><b>${title}</b><small>${sub}</small></span></button></li>`;
  const imgs = pageImageIds(p).length;
  openSheet(`<h2>Exportar «${esc(pageTitle(p))}»</h2>
    <ul class="list linklist">
      <li><button class="row-link" data-act="page-copy-md">${icon('copy', { size: 20 })}<span><b>Copiar como texto</b><small>Con títulos, listas y tablas en Markdown, para pegarlo donde quieras</small></span></button></li>
      ${opt('docx', 'file-text', 'Word (.docx)', 'Con títulos, viñetas, tablas, colores e imágenes. Se abre en Word, Google Docs o Pages')}
      ${opt('pdf', 'download', 'PDF', 'Se abre la ventana de imprimir: elige «Guardar como PDF»')}
      ${opt('md', 'code', `Markdown${imgs ? ' (.zip con las imágenes)' : ' (.md)'}`, 'Para abrirlo en otras aplicaciones de notas. Conserva el formato y los enlaces [[ ]]')}
      ${opt('html', 'link', 'Página web (.html)', 'Un solo archivo con todo dentro, para verlo en cualquier navegador')}
    </ul>
    <div class="btnrow"><span class="spacer"></span><button class="ghost" data-act="close-sheet">Cerrar</button></div>`);
}
export async function exportPage(fmt) {
  const p = curPage();
  if (!p) return;
  const open = document.querySelector('[data-block-input]');
  if (open) commitBlockEl(open);
  const name = safeName(pageTitle(p)), ids = pageImageIds(p);
  closeSheet();
  toast('Preparando…');
  try {
    if (fmt === 'md') {
      if (!ids.length) return download(pageToMarkdown(p), `${name}.md`, 'text/markdown;charset=utf-8');
      const names = new Map(), files = [];
      for (const id of ids) { const im = await exportImage(id); if (im) { names.set(id, `${id}.${im.ext}`); files.push({ name: `imagenes/${id}.${im.ext}`, data: im.bytes }); } }
      files.unshift({ name: `${name}.md`, data: markdownWithImages(p, names) });
      return downloadBlob(new Blob([writeZip(files)], { type: 'application/zip' }), `${name}.zip`);
    }
    if (fmt === 'docx') {
      const images = new Map();
      for (const id of ids) { const im = await exportImage(id, { wordSafe: true }); if (im) images.set(id, im); }
      return downloadBlob(new Blob([pageToDocx(p, images)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), `${name}.docx`);
    }
    // HTML y PDF: un solo archivo con las imágenes dentro
    const urls = new Map();
    for (const id of ids) { const b = await imageBlob(id); const u = b && await toDataUrl(b); if (u) urls.set(id, u); }
    if (fmt === 'html') return download(pageToHTML(p, urls), `${name}.html`, 'text/html;charset=utf-8');
    // PDF: la página en un marco invisible, y la ventana de imprimir del navegador
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(frame);
    frame.srcdoc = pageToHTML(p, urls);
    frame.onload = () => {
      setTimeout(() => {
        try { frame.contentWindow.focus(); frame.contentWindow.print(); }
        catch { download(pageToHTML(p, urls, { print: true }), `${name}.html`, 'text/html;charset=utf-8'); toast('Abre el archivo y elige «Imprimir» → «Guardar como PDF»'); }
        setTimeout(() => frame.remove(), 60000);
      }, 250);
    };
  } catch (e) { console.error(e); toast('No se ha podido exportar'); }
}
// Todos los apuntes, en Markdown y por carpetas, con sus imágenes (para una copia o para llevarlos a Obsidian)
export async function exportAllNotes() {
  const pages = [...S.pages.values()];
  if (!pages.length) return toast('No tienes apuntes todavía');
  toast('Preparando…');
  const files = [], used = new Set(), names = new Map();
  for (const id of new Set(pages.flatMap(pageImageIds))) { const im = await exportImage(id); if (im) { names.set(id, `${id}.${im.ext}`); files.push({ name: `imagenes/${id}.${im.ext}`, data: im.bytes }); } }
  for (const p of pages) {
    const dirs = pageFolder(p) ? folderPath(S.folders, p.folder_id).map(f => safeName(f.name)) : [];
    let path = [...dirs, safeName(pageTitle(p))].join('/'), k = 2;
    while (used.has(path.toLowerCase())) path = `${[...dirs, safeName(pageTitle(p))].join('/')} (${k++})`;
    used.add(path.toLowerCase());
    files.push({ name: `${path}.md`, data: markdownWithImages(p, names, `${'../'.repeat(dirs.length)}imagenes`) });
  }
  downloadBlob(new Blob([writeZip(files)], { type: 'application/zip' }), `Apuntes de Flaski ${new Date().toISOString().slice(0, 10)}.zip`);
}
// Las imágenes que vienen dentro de lo importado (data: o archivos) se guardan como las demás
async function storeImages(blocks) {
  for (const b of blocks) {
    if (b.type !== 'img' || b.src) continue;
    try {
      const blob = b.blob || (b.dataUrl ? await (await fetch(b.dataUrl)).blob() : null);
      if (blob) { const id = newImageId(); await storeImage(id, blob, blob.type || 'image/png'); b.src = id; }
    } catch { /* se queda sin imagen */ }
    delete b.dataUrl; delete b.blob;
  }
  return blocks.filter(b => b.type !== 'img' || b.src);
}
const EXT = name => String(name).split('.').pop().toLowerCase();
// Un archivo → [{ title, blocks }] (un .zip puede traer varios apuntes)
export async function fileToPages(file) {
  const ext = EXT(file.name), title = titleFromFile(file.name);
  if (ext === 'docx') {
    const html = await docxToHTML(await bytesOf(file));
    const blocks = htmlToBlocks(html) || [];
    const t = blocks[0]?.type === 'h1' ? blocks.shift().text.replace(/[*_]/g, '') : title;
    return [{ title: t, blocks: await storeImages(blocks) }];
  }
  if (ext === 'html' || ext === 'htm') {
    const html = await file.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const blocks = htmlToBlocks(doc.body?.innerHTML || '') || [];
    const t = doc.title?.trim() || (blocks[0]?.type === 'h1' ? blocks.shift().text : title);
    if (doc.title?.trim() && blocks[0]?.type === 'h1' && sameTitle(blocks[0].text, doc.title)) blocks.shift();
    return [{ title: t, blocks: await storeImages(blocks) }];
  }
  if (ext === 'csv' || ext === 'tsv') return [{ title, blocks: csvToBlocks(await file.text()) }];
  if (/^image\//.test(file.type)) { const id = await saveImage(file); return id ? [{ title, blocks: [imageBlock(id)] }] : []; }
  if (ext === 'zip') {
    const zip = readZip(await bytesOf(file));
    const out = [], stored = new Map();
    const names = [...zip.keys()];
    for (const path of names.filter(n => /\.(md|markdown|txt)$/i.test(n) && !/(^|\/)(__MACOSX|\.)/.test(n))) {
      let md = new TextDecoder().decode(await zip.get(path).read());
      // Imágenes citadas con su ruta dentro del .zip (relativa al apunte) o por su nombre (![[foto.png]] de Obsidian)
      const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
      for (const ref of markdownImageRefs(md)) {
        let p = decodeURIComponent(ref.path);
        let full = ref.wiki ? names.find(n => n.split('/').pop() === p.split('/').pop()) : (dir + p).split('/').reduce((a, seg) => (seg === '..' ? a.slice(0, -1) : seg === '.' ? a : [...a, seg]), []).join('/');
        if (!full || !zip.has(full) || !imageType(full)) continue;
        if (!stored.has(full)) { const id = newImageId(); await storeImage(id, await zip.get(full).read(), imageType(full)); stored.set(full, id); }
        md = md.split(ref.full).join(`![${ref.alt}](img:${stored.get(full)})`);
      }
      out.push(markdownToPage(md, path));
    }
    if (!out.length) throw new Error(`«${file.name}» no tiene apuntes en Markdown dentro.`);
    return out;
  }
  if (['md', 'markdown', 'txt'].includes(ext) || file.type.startsWith('text/')) return [markdownToPage(await file.text(), file.name)];
  throw new Error(`No sé abrir «${file.name}». Prueba con PDF, Word, Markdown, HTML o CSV.`);
}
// Importar: en el apunte abierto (se añade al final, o lo llena si está vacío) o como apuntes nuevos (uno por archivo)
async function importNoteFiles(files, into) {
  files = [...files];
  if (!files.length) return;
  // Los PDF van por su camino (con su progreso y las sugerencias de tarjetas)
  if (files.length === 1 && EXT(files[0].name) === 'pdf') {
    if (!into) newPage({ title: titleFromFile(files[0].name) });
    return importPdf(files[0]);
  }
  openSheet(`<h2 class="sheet-hand">Importar</h2><p class="muted" role="status" id="impStatus">Leyendo…</p>`);
  const status = t => { const el = $('#impStatus'); if (el) el.textContent = t; };
  const made = [], errors = [];
  for (const [k, f] of files.entries()) {
    status(`Leyendo «${f.name}»${files.length > 1 ? ` (${k + 1} de ${files.length})` : ''}…`);
    try {
      if (EXT(f.name) === 'pdf') { errors.push(`«${f.name}»: los PDF, de uno en uno`); continue; }
      made.push(...await fileToPages(f));
    } catch (e) { console.error(e); errors.push(e.message || `No se ha podido leer «${f.name}»`); }
  }
  flushUploads();
  const good = made.filter(x => x.blocks.length);
  if (!good.length) {
    return openSheet(`<h2>No se ha podido importar</h2><p>${esc(errors[0] || 'No se ha encontrado nada que importar.')}</p><div class="btnrow"><span class="spacer"></span><button class="primary" data-act="close-sheet">Cerrar</button></div>`);
  }
  closeSheet();
  if (into && curPage()) {
    const p = curPage(), open = document.querySelector('[data-block-input]');
    if (open) commitBlockEl(open);
    const empty = !p.blocks.some(b => b.text.trim() || b.type === 'img' || b.type === 'hr');
    const add = good.flatMap((x, i) => [...(empty && i === 0 ? [] : x.title ? [newBlock('h1', x.title)] : []), ...x.blocks]);
    if (empty) p.blocks = add; else p.blocks.push(...add);
    if (!String(p.title || '').trim() && good[0].title) p.title = good[0].title;
    savePageSoon(p, 0);
    renderPage();
    toast(`Importado${errors.length ? ` (${errors.length} con problemas)` : ''}`);
  } else {
    const folder = S.view === 'decks' ? S.folderId : S.view === 'page' ? pageFolder(curPage()) : null;
    const pages = good.map(x => { const p = { id: api.newId(), owner: S.uid, title: x.title || '', icon: '', deck_id: null, folder_id: folder || null, tags: [], blocks: x.blocks }; S.pages.set(p.id, p); savePageSoon(p, 0); return p; });
    if (pages.length === 1) go('page', { pageId: pages[0].id });
    else go('decks', { folderId: folder || null });
    toast(`${plural(pages.length, 'apunte importado', 'apuntes importados')}${errors.length ? ` · ${errors.length} con problemas` : ''}`);
  }
  if (errors.length) console.warn(errors);
}
let importInto = false;
export const setImportInto = v => { importInto = v; };
$('#noteFile').addEventListener('change', e => { const f = e.target.files; if (f?.length) importNoteFiles(f, importInto); e.target.value = ''; });
// Crear una tarjeta (o un hueco) con lo seleccionado en los apuntes, ya vinculada a su bloque
// «Hueco»: la pregunta de huecos se crea al momento (sin hoja), con «Deshacer» y «Ver»
export async function clozeNow() {
  const sel = S.pageSel, p = curPage();
  if (!sel || !p) return;
  const deckId = p.deck_id && S.decks.has(p.deck_id) ? p.deck_id : [...S.decks.values()].find(d => !d.archived)?.id;
  if (!deckId) return cardFromSelection('cloze');   // sin listas: la hoja deja crear una
  const open = document.querySelector('[data-block-input]');
  if (open) commitBlockEl(open);
  const b = p.blocks.find(x => x.id === sel.blockId), text = sel.text.trim();
  if (!b || !text) return;
  const sentence = sentences(b.text).find(x => x.includes(text));
  const x = sentence && sentence !== b.text.trim() ? clozeFrom(sentence, text) : clozeFrom(b.text, text, sel.at);
  if (!x) return cardFromSelection('cloze');
  getSelection()?.removeAllRanges();
  S.pageSel = null;
  let made;
  try { made = await saveNote({ type: getType('cloze'), fields: { x }, deckId, source: { page_id: p.id, block_id: b.id } }); } catch (err) { return fail(err); }
  saveSnapSoon();
  if (curPage() === p) redrawBlocks();
  toastAction('Hueco creado', 'Deshacer', async () => {
    for (const c of made) { S.cards.delete(c.id); S.progress.delete(c.id); await api.deleteCard(c.id).catch(() => {}); }
    saveSnapSoon();
    if (curPage() === p) redrawBlocks();
  }, { second: { label: 'Ver', fn: () => made[0] && blockCardsSheet(b.id) } });
}
// «Estudiar · N» de arriba, al día (al crear o borrar preguntas sin volver a pintar el apunte)
function refreshStudy() {
  const p = curPage(), top = $('#pgTop');
  if (!p || !top || S.session) return;
  const scope = `page:${p.id}`, total = [...pageCards(p.id).values()].reduce((s, l) => s + l.length, 0);
  const pend = total ? pendingIn(scope) : 0;
  let btn = top.querySelector('.pg-study');
  if (!pend) { btn?.remove(); return; }
  if (!btn) { top.insertAdjacentHTML('beforeend', `<button type="button" class="primary small-btn pg-study" data-start="${scope}"></button>`); btn = top.querySelector('.pg-study'); }
  btn.textContent = `Estudiar · ${pend}`;
  btn.setAttribute('aria-label', `Estudiar este apunte: ${plural(pend, 'pregunta', 'preguntas')}${pend < total ? ' hoy' : ''}`);
}
// Lo que es hueco en alguna pregunta del bloque, marcado en el texto (lavanda con una línea azul debajo)
function paintGaps() {
  if (!window.CSS?.highlights || !window.Highlight) return;
  const p = curPage();
  if (!p || rvOn(p)) { CSS.highlights.delete('gap'); return; }
  const cards = pageCards(p.id), ranges = [];
  for (const nb of document.querySelectorAll('#pgBlocks .nb')) {
    const list = cards.get(nb.dataset.block) || [];
    const gaps = list.filter(c => ['cloze', 'clozechoice'].includes(c.type_id)).flatMap(c => [...String(c.fields?.x || '').matchAll(/\{\{(.+?)(?:::.+?)?\}\}/g)].map(m => toPlain(m[1]).trim())).filter(Boolean);
    if (!gaps.length) continue;
    const root = nb.querySelector('.nb-text.md');
    if (!root || root.matches('[data-block-input]')) continue;
    const nodes = [];
    let text = '';
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const n = w.currentNode; if (n.parentElement.closest('.mk, rt')) continue; nodes.push({ n, at: text.length }); text += n.data; }
    const at = x => { let j = nodes.length - 1; while (j > 0 && nodes[j].at > x) j--; return [nodes[j].n, x - nodes[j].at]; };
    const end = x => { let j = nodes.length - 1; while (j > 0 && nodes[j].at >= x) j--; return [nodes[j].n, x - nodes[j].at]; };
    for (const g of new Set(gaps)) {
      const k = text.indexOf(g);
      if (k < 0 || !nodes.length) continue;
      const r = document.createRange();
      r.setStart(...at(k)); r.setEnd(...end(k + g.length));
      ranges.push(r);
    }
  }
  CSS.highlights.set('gap', new Highlight(...ranges));
}
export function cardFromSelection(kind) {
  const sel = S.pageSel, p = curPage();
  if (!sel || !p) return;
  const open = document.querySelector('[data-block-input]');
  if (open) commitBlockEl(open);
  const b = p.blocks.find(x => x.id === sel.blockId);
  if (!b) return;
  const deckId = p.deck_id && S.decks.has(p.deck_id) ? p.deck_id : [...S.decks.values()].find(d => !d.archived)?.id;
  const text = sel.text.trim();
  let prefill = null;
  if (kind === 'cloze') {
    // Solo la frase donde está lo seleccionado (no todo el párrafo)
    const sentence = sentences(b.text).find(x => x.includes(text));
    const x = sentence && sentence !== b.text.trim() ? clozeFrom(sentence, text) : clozeFrom(b.text, text, sel.at);
    if (x) prefill = { typeId: 'cloze', fields: { x } };
    else toast('No se ha podido marcar el hueco aquí: complétalo a mano');
  }
  // Básica: la frase donde está lo seleccionado, con un hueco en su sitio, como pregunta («El Terror lo dirigió ___ entre…»)
  const sentence = sentences(plainText(b.text)).find(x => x.includes(text)) || '';
  const ask = sentence && sentence !== text ? sentence.replace(text, '___') : '';
  if (!prefill) prefill = deckLang(deckId) ? { typeId: 'vocab', fields: { w: text } } : { typeId: 'basic', fields: { q: ask, a: text } };
  getSelection()?.removeAllRanges();
  S.pageSel = null;
  questionSheet({ deckId, prefill, source: { page_id: p.id, block_id: b.id } });
}
export function blockCardsSheet(blockId, sec = null) {
  const p = curPage(), b = p?.blocks.find(x => x.id === blockId);
  if (!p || !b) return;
  const isSec = sec ?? ['h1', 'h2', 'h3'].includes(b.type);
  const ids = new Set(isSec ? sectionIds(p.blocks, blockId) : [blockId]);
  const list = cardList().filter(c => c.page_id === p.id && ids.has(c.block_id));
  const scope = `page:${p.id}:${blockId}`, pend = list.length ? pendingIn(scope) : 0, now = Date.now();
  const when = c => { const pr = S.progress.get(c.id), st = statusOf([c]); return !pr ? 'Sin estudiar' : pr.due <= now ? `${statusLabel(st)} · toca hoy` : `${statusLabel(st)} · vuelve en ${fmtWhen(pr.due, now).replace(/^(\d+) d$/, (m, d) => (d === '1' ? '1 día' : `${d} días`))}`; };
  openSheet(`<h2>${isSec ? esc(toPlain(b.text) || 'Este apartado') : 'Preguntas de esta parte'}</h2>
    <ul class="bq-list">${list.map(c => `<li class="bq"><span class="bq-dot st-${statusOf([c])}" aria-hidden="true"></span><span class="bq-t"><b>${fmt(c.front)}</b><span class="bq-a">${fmt(c.back)}</span><small>${esc(when(c))}</small></span>
      <button type="button" class="iconbtn bq-edit" data-qc-card="${c.id}" aria-label="Editar la pregunta" title="Editar">${icon('pencil', { size: 18 })}</button></li>`).join('')}</ul>
    <div class="btnrow bq-foot"><button type="button" class="ghost" data-act="bq-more" data-block="${blockId}">＋ Otra</button><span class="spacer"></span>
      ${pend ? `<button type="button" class="primary" data-start="${scope}">${isSec ? 'Estudiar este apartado' : `Estudiar ${pend === 1 ? 'esta' : `estas ${pend}`}`}</button>` : '<span class="muted small">Todo al día</span>'}</div>`);
}
// «＋ Otra»: una pregunta más de esa parte
export function blockCardMore(blockId) {
  const p = curPage();
  if (!p) return;
  const deckId = p.deck_id && S.decks.has(p.deck_id) ? p.deck_id : [...S.decks.values()].find(d => !d.archived)?.id;
  questionSheet({ deckId, source: { page_id: p.id, block_id: blockId } });
}
// Móvil: mientras escribes en un apunte con el teclado abierto, la barra de abajo se esconde (taparía la línea
// que estás editando). Con el teclado cerrado vuelve, aunque el cursor siga en el bloque
const typingIn = el => !!el?.closest?.('#pgBlocks, .pg-head') && (el.isContentEditable || el.matches('textarea, input'));
const kbOpen = () => { try { return !!window.visualViewport && visualViewport.height < innerHeight - 120; } catch { return false; } };
const syncTyping = (el = document.activeElement) => document.body.classList.toggle('pg-typing', typingIn(el) && kbOpen());
document.addEventListener('focusin', e => syncTyping(e.target));
// Escribiendo en un bloque: la barra de arriba cambia (deshacer, rehacer, «Guardado» y «…») y la del teclado dice el tipo
let writingOff = 0;
document.addEventListener('focusin', e => {
  if (S.view !== 'page' || !e.target.closest?.('#pgBlocks')) return;
  clearTimeout(writingOff);
  document.body.classList.add('pg-writing');
  drawKbBar();
});
document.addEventListener('focusout', () => {
  clearTimeout(writingOff);
  writingOff = setTimeout(() => { if (!typingBlock()) { document.body.classList.remove('pg-writing'); if (S.convert) closeConvert(false); } }, 60);
});
// Dónde está el cursor en el bloque que se escribe
const caretIn = el => (el?._live ? selOffsets(el) : el?.matches?.('textarea[data-block-input]') ? { a: el.selectionStart, b: el.selectionEnd } : null);
// Cambiar el tipo del bloque donde se escribe, con su texto y el cursor donde estaba
export function changeType(b, type, caret = null) {
  const el = document.activeElement, p = curPage();
  if (!b || !p || b.type === type) return;
  const o = caret || caretIn(el);
  if (el?.matches?.('[data-block-input]')) commitBlockEl(el);
  // Los de «Todos los bloques» que no son un tipo: un enlace, un ejemplo o una tabla de vocabulario
  if (type === 'x-link') {
    redrawBlocks(b.id, o ? { a: o.a, b: o.a } : b.text.length);
    const ed = document.querySelector(`[data-block-input="${b.id}"]`), at = o ? o.a : b.text.length;
    if (ed?._live) { liveSet(ed, b.text.slice(0, at) + '[[' + b.text.slice(at), at + 2); wikiCheck(ed); }
    return;
  }
  if (type === 'x-example') { const r = changeType(b, 'callout', o); b.icon = '✏️'; savePageSoon(p); redrawBlocks(b.id, o ? { a: o.a, b: o.b } : b.text.length); return r; }
  if (type === 'x-vocab') {
    const nb = newBlock();
    p.blocks.splice(p.blocks.indexOf(b) + (b.text.trim() ? 1 : 0), b.text.trim() ? 0 : 1, nb);
    return retypeBlock(nb, 'table', '| Palabra | Significado |\n| --- | --- |\n|  |  |');
  }
  if (CONVERT.includes(b.type) && CONVERT.includes(type)) {
    histRecord();
    convertBlocks([b.id], type);
    histRecord();
    return redrawBlocks(b.id, o ? { a: o.a, b: o.b } : b.text.length);
  }
  // Tabla, imagen o separador: en su sitio si el bloque está vacío; si no, debajo
  if (!b.text.trim()) return retypeBlock(b, type);
  const nb = newBlock(), i = p.blocks.indexOf(b);
  p.blocks.splice(i + 1, 0, nb);
  retypeBlock(nb, type);
}
/* ---------- «Convertir en»: en el sitio del teclado ---------- */
// El teclado se esconde (inputmode «none») pero el cursor sigue en el bloque; al elegir, el bloque cambia y vuelve
export function toggleConvert(from = null) {
  if (S.convert) return closeConvert();
  const el = document.activeElement;
  const b = typingBlock() || (S.pageSel && curPage()?.blocks.find(x => x.id === S.pageSel.blockId));
  if (!b) return;
  S.convert = { blockId: b.id, caret: caretIn(el) || (S.pageSel?.end != null ? { a: S.pageSel.at, b: S.pageSel.end } : null) };
  if (el?.matches?.('[data-block-input]')) el.setAttribute('inputmode', 'none');
  let pn = $('#cvPanel');
  if (!pn) { pn = document.createElement('div'); pn.id = 'cvPanel'; pn.className = 'cv-panel'; pn.setAttribute('role', 'dialog'); pn.setAttribute('aria-label', 'Convertir el bloque'); document.body.appendChild(pn); }
  pn.innerHTML = convertHTML(b.type);
  pn.hidden = false;
  // Desde la barra flotante del ordenador: un desplegable debajo de ella
  const fl = from && $('#selBar.float');
  pn.classList.toggle('is-drop', !!fl);
  if (fl) { const r = fl.getBoundingClientRect(); pn.style.left = `${Math.max(8, Math.min(innerWidth - 408, r.left))}px`; pn.style.top = `${r.bottom + 6}px`; }
  else { pn.style.left = pn.style.top = ''; }
  document.body.classList.toggle('pg-converting', !fl);
  drawKbBar();
}
export function closeConvert(back = true) {
  const c = S.convert;
  S.convert = null;
  const pn = $('#cvPanel');
  if (pn) pn.hidden = true;
  document.body.classList.remove('pg-converting');
  const el = document.querySelector('[data-block-input][inputmode="none"]');
  if (el) { el.removeAttribute('inputmode'); if (back && c) redrawBlocks(c.blockId, c.caret || undefined); }
  drawKbBar();
}
// «⋯ Todos»: la hoja con buscador (el cursor, ya en el buscador)
export function openAllBlocks() {
  const c = S.convert, b = c && curPage()?.blocks.find(x => x.id === c.blockId);
  if (!b) return;
  S.convertFor = c;
  closeConvert(false);
  openSheet(`<h2>Todos los bloques</h2>
    <input type="search" id="abSearch" class="ab-search" placeholder="Busca un bloque" aria-label="Buscar un bloque" autocomplete="off" enterkeyhint="go">
    <div id="abList" class="ab">${allBlocksHTML(b.type)}</div>`);
  setTimeout(() => $('#abSearch')?.focus(), 30);
}
export function filterAllBlocks(q) {
  const c = S.convertFor, b = c && curPage()?.blocks.find(x => x.id === c.blockId), el = $('#abList');
  if (el && b) el.innerHTML = allBlocksHTML(b.type, q);
}
// Elegir en «Convertir en» o en «Todos los bloques»
export function pickConvert(type) {
  const c = S.convert || S.convertFor, b = c && curPage()?.blocks.find(x => x.id === c.blockId);
  S.convertFor = null;
  if (S.convert) { S.convert = null; $('#cvPanel').hidden = true; document.body.classList.remove('pg-converting'); document.querySelector('[data-block-input][inputmode="none"]')?.removeAttribute('inputmode'); }
  if (!$('#sheet').hidden) closeSheet();
  if (b) changeType(b, type, c.caret);
}
// La barra del teclado: sangría, Tab en el código, filas y columnas de una tabla
export function kbTool(act) {
  const b = typingBlock(), el = document.activeElement;
  if (!b || !el) return;
  if (act === 'kb-row' || act === 'kb-col') return tableAction(b.id, act === 'kb-row' ? 'row-below' : 'col-right');
  el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: act === 'kb-outdent', bubbles: true, cancelable: true }));
  setTimeout(drawKbBar, 0);
}
// «＋ Pregunta»: con texto seleccionado, la pregunta de eso; si no, la del bloque entero
export function kbCard() {
  const b = typingBlock();
  if (!b) return;
  if (!S.pageSel?.text?.trim()) S.pageSel = { blockId: b.id, text: toPlain(b.text), at: 0 };
  cardFromSelection('card');
}
// Mantener pulsado el tipo: el cambio rápido (deslizar hasta un tipo y soltar)
let quickAt = 0;
export const quickJust = () => Date.now() - quickAt < 500;
document.addEventListener('pointerdown', e => { if (quickStart(e, changeType)) e.target.closest('.kb-type')?.setPointerCapture?.(e.pointerId); });
document.addEventListener('pointermove', e => { if (quickMove(e)) e.preventDefault(); });
document.addEventListener('pointerup', () => { if (quickEnd()) quickAt = Date.now(); });
document.addEventListener('pointercancel', quickCancel);
document.addEventListener('focusout', e => syncTyping(e.relatedTarget));
try { window.visualViewport?.addEventListener('resize', () => syncTyping()); } catch { /* sin visualViewport: la barra no se esconde */ }
