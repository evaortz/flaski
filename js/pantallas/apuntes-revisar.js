// Flaski · apuntes: las preguntas posibles (sugerencias sin IA) dentro del propio apunte. Bajo el título solo hay un
// aviso («✨ 3 preguntas posibles · Revisar»); con «Revisar», los trozos de los que sale una se subrayan con puntos y al
// tocar uno sale su tarjeta (crear, editar, descartar; también deslizando)
import { icon } from '../icons.js';
import { $, S, esc, toast, fail } from '../comun.js';
import { toPlain } from '../inline.js';
import { suggestFor, sugHidden, setSugHidden, makeSuggested, sugAnswer } from './sugerencias.js';
import { curPage, redrawBlocks } from './apuntes.js';
import { readOn, rvOn } from './apuntes-repaso.js';
import { cardForm } from './editor.js';
import { plural } from './mazos.js';

const deckOf = p => (p.deck_id && S.decks.has(p.deck_id) ? p.deck_id : '');
export const sugList = (p = curPage()) => { const hidden = sugHidden(p.id); return suggestFor(p, deckOf(p)).filter(x => !hidden.has(x.id)); };

// El aviso bajo el título (no en Leer ni en Repasar)
export function drawSugNote(n = null) {
  const el = $('#pgSugNote'), p = curPage();
  if (!el || !p) return;
  if (n == null) n = sugList(p).length;
  el.hidden = !n || !!S.sugRev || readOn(p) || rvOn(p);
  el.innerHTML = `${icon('sugerencia', { size: 16 })}<span>${plural(n, 'pregunta posible', 'preguntas posibles')}</span><span aria-hidden="true">·</span><button type="button" class="link" data-act="sug-review">Revisar</button>`;
}

/* ---------- Revisar: subrayado de puntos y la tarjeta de cada una ---------- */
export function startSugReview() {
  const p = curPage();
  if (!p) return;
  const list = sugList(p);
  if (!list.length) return toast('No hay preguntas posibles en este apunte');
  document.querySelector('[data-block-input]')?.blur();
  S.sugRev = { pageId: p.id, list, i: -1 };
  document.body.classList.add('pg-sugrev');
  $('#pgTop')?.insertAdjacentHTML('afterend', '<div id="sgStrip" class="sg-strip" role="status"></div>');
  drawSugNote();
  paintSugReview();
}
export function endSugReview() {
  if (!S.sugRev) return;
  S.sugRev = null;
  document.body.classList.remove('pg-sugrev');
  $('#sgStrip')?.remove();
  $('#sgCard')?.remove();
  if (window.CSS?.highlights) { CSS.highlights.delete('sug'); CSS.highlights.delete('sug-cur'); }
  drawSugNote();
}
// Lo que se subraya de cada una: su respuesta en el texto del bloque (o, si no está tal cual, el bloque entero)
function rangeFor(x) {
  const root = document.querySelector(`#pgBlocks .nb[data-block="${x.blockId}"] .nb-text`);
  if (!root || root.matches('textarea')) return null;
  const nodes = [];
  let text = '';
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const n = w.currentNode; if (n.parentElement.closest('.mk, rt')) continue; nodes.push({ n, at: text.length }); text += n.data; }
  if (!nodes.length) return null;
  const at = k => { let j = nodes.length - 1; while (j > 0 && nodes[j].at > k) j--; return [nodes[j].n, k - nodes[j].at]; };
  const end = k => { let j = nodes.length - 1; while (j > 0 && nodes[j].at >= k) j--; return [nodes[j].n, k - nodes[j].at]; };
  const fold = s => s.toLocaleLowerCase();
  let a = -1, len = 0;
  for (const ans of [...String(sugAnswer(x) || '').split(' · '), x.back].map(s => toPlain(String(s || '')).trim()).filter(s => s.length > 1)) {
    a = fold(text).indexOf(fold(ans));
    if (a >= 0) { len = ans.length; break; }
  }
  if (a < 0) { a = text.search(/\S/); len = text.trimEnd().length - Math.max(0, a); }
  if (a < 0 || len <= 0) return null;
  const r = document.createRange();
  r.setStart(...at(a)); r.setEnd(...end(a + len));
  return r;
}
export function paintSugReview() {
  const R = S.sugRev, strip = $('#sgStrip');
  if (!R) return;
  if (strip) strip.innerHTML = `<span>Toca lo subrayado · ${plural(R.list.length, 'posible', 'posibles')}</span><button type="button" class="link" data-act="sug-done">Listo</button>`;
  for (const x of R.list) x._r = rangeFor(x);
  if (window.CSS?.highlights && window.Highlight) {
    CSS.highlights.set('sug', new Highlight(...R.list.map(x => x._r).filter(Boolean)));
    const cur = R.list[R.i]?._r;
    if (cur) CSS.highlights.set('sug-cur', new Highlight(cur)); else CSS.highlights.delete('sug-cur');
  }
}
// Un toque en el apunte mientras se revisa: la sugerencia de lo subrayado que hay ahí (o nada)
export function sugTap(x, y) {
  const R = S.sugRev;
  if (!R) return false;
  const i = R.list.findIndex(s => s._r && [...s._r.getClientRects()].some(r => x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 6 && y <= r.bottom + 6));
  if (i >= 0) showSug(i);
  return true;
}
export function showSug(i) {
  const R = S.sugRev;
  if (!R || !R.list.length) return endSugReview();
  R.i = (i + R.list.length) % R.list.length;
  const x = R.list[R.i];
  let el = $('#sgCard');
  if (!el) { el = document.createElement('div'); el.id = 'sgCard'; el.className = 'sg-card'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Pregunta posible'); $('#main').appendChild(el); }
  el.innerHTML = `<div class="sg-top"><span class="sg-kind">${esc(x.label || 'Pregunta')}</span><span class="spacer"></span>
      <button type="button" class="iconbtn" data-act="sug-prev" aria-label="Anterior">${icon('chevron-left', { size: 18 })}</button><span class="sg-n">${R.i + 1} de ${R.list.length}</span>
      <button type="button" class="iconbtn" data-act="sug-next" aria-label="Siguiente">${icon('chevron-right', { size: 18 })}</button></div>
    <p class="sg-q">${esc(toPlain(x.front))}</p><p class="sg-a">${esc(toPlain(x.back))}</p>
    <div class="sg-btns"><button type="button" class="ghost" data-act="sug-discard">Descartar</button><button type="button" class="ghost" data-act="sug-edit">Editar</button><span class="spacer"></span><button type="button" class="primary" data-act="sug-make">Crear pregunta</button></div>`;
  el.style.transform = '';
  paintSugReview();
  x._r?.startContainer?.parentElement?.closest('.nb')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
// Quitar la de ahora de la lista y pasar a la siguiente (con la última, se acaba)
function nextAfter() {
  const R = S.sugRev;
  R.list.splice(R.i, 1);
  if (!R.list.length) { endSugReview(); return toast('Ya has revisado todas'); }
  showSug(Math.min(R.i, R.list.length - 1));
}
export async function sugMake() {
  const R = S.sugRev, p = curPage(), x = R?.list[R.i];
  if (!x || !p) return;
  try { await makeSuggested(p, [x], deckOf(p) || 'new'); } catch (err) { return fail(err); }
  toast('Pregunta creada');
  redrawBlocks();
  nextAfter();
}
export function sugDiscard() {
  const R = S.sugRev, p = curPage(), x = R?.list[R.i];
  if (!x || !p) return;
  const set = sugHidden(p.id);
  set.add(x.id);
  setSugHidden(p.id, set);
  nextAfter();
}
export function sugEdit() {
  const R = S.sugRev, p = curPage(), x = R?.list[R.i];
  if (!x || !p) return;
  const deckId = deckOf(p) || [...S.decks.values()].find(d => !d.archived)?.id;
  R.list.splice(R.i, 1);
  $('#sgCard')?.remove();
  R.i = -1;
  paintSugReview();
  cardForm(null, { deckId, prefill: { typeId: x.typeId, fields: { ...x.fields }, hint: x.hint || '' }, source: { page_id: p.id, block_id: x.blockId } });
}
// La tarjeta también se desliza: a la derecha la crea, a la izquierda la descarta
let drag = null;
document.addEventListener('pointerdown', e => { const c = e.target.closest?.('#sgCard'); if (c && !e.target.closest('button')) drag = { x: e.clientX, c, dx: 0 }; });
document.addEventListener('pointermove', e => { if (!drag) return; drag.dx = e.clientX - drag.x; drag.c.style.transform = `translateX(${drag.dx}px) rotate(${drag.dx / 40}deg)`; });
document.addEventListener('pointerup', () => {
  if (!drag) return;
  const { dx, c } = drag;
  drag = null;
  if (dx > 90) sugMake(); else if (dx < -90) sugDiscard(); else c.style.transform = '';
});
