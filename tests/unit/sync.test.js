// Sincronizar entre dispositivos (js/sync.js): juntar cambios campo a campo, juntar apuntes bloque a bloque,
// filas creadas sin conexión y aplicar solo lo que ha cambiado en la nube
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { same, mergeFields, mergePage, fillRow, applyRowOps, applyDelta, latestStamp } from '../../js/sync.js';

test('same: sin importar el orden de las claves, null y undefined, y fechas en distinto formato', () => {
  assert.ok(same({ a: 1, b: [1, { x: 2, y: 3 }] }, { b: [1, { y: 3, x: 2 }], a: 1 }));
  assert.ok(same(null, undefined));
  assert.ok(same({ a: 1, b: undefined }, { a: 1 }));
  assert.ok(same('2026-11-18T10:00:00Z', '2026-11-18T10:00:00.000+00:00'));
  assert.ok(!same([1, 2], [2, 1]));
  assert.ok(!same('', null));
});

test('mergeFields: lo que nadie más tocó se cambia; si los dos lo tocaron, gana lo más reciente', () => {
  const cur = { id: 'c', fields: { q: 'casa (B)', a: 'ev' }, hint: '', updated_at: '2026-11-18T11:00:00Z' };
  // Aquí se cambió la pista a las 10 (antes que B): la pista nadie más la tocó, así que vale
  assert.deepEqual(mergeFields(cur, { hint: '' }, { hint: 'h' }, '2026-11-18T10:00:00Z'), { apply: { hint: 'h' }, lost: [] });
  // Aquí se cambió la pregunta a las 10 y B la cambió a las 11: gana la de B
  assert.deepEqual(mergeFields(cur, { fields: { q: 'casa', a: 'ev' } }, { fields: { q: 'casa (A)', a: 'ev' } }, '2026-11-18T10:00:00Z'), { apply: {}, lost: ['fields'] });
  // …y si lo de aquí es de las 12, gana lo de aquí
  assert.deepEqual(mergeFields(cur, { fields: { q: 'casa', a: 'ev' } }, { fields: { q: 'casa (A)', a: 'ev' } }, '2026-11-18T12:00:00Z').apply, { fields: { q: 'casa (A)', a: 'ev' } });
  // Sin fecha en la nube (tabla sin updated_at): lo de aquí
  assert.deepEqual(mergeFields({ id: 'c', name: 'B' }, { name: 'X' }, { name: 'A' }, 1).apply, { name: 'A' });
  // Lo que ya está igual no se escribe; updated_at nunca se copia tal cual
  assert.deepEqual(mergeFields(cur, {}, { hint: '', updated_at: 'x' }, 0), { apply: {}, lost: [] });
});

const page = (blocks, extra = {}) => ({ id: 'p', title: 'T', icon: '', deck_id: null, folder_id: null, tags: [], blocks: blocks.map(([id, text]) => ({ id, type: 'p', text })), ...extra });
const texts = r => r.blocks.map(b => `${b.id}:${b.text}`);

test('mergePage: cambios en bloques distintos se juntan', () => {
  const base = page([['a', '1'], ['b', '2'], ['c', '3']]);
  const mine = page([['a', '1 aquí'], ['b', '2'], ['n', 'nuevo aquí'], ['c', '3']]);
  const theirs = page([['a', '1'], ['c', '3 allí'], ['m', 'nuevo allí']], { title: 'T2' });   // allí se borró b
  const r = mergePage(base, mine, theirs);
  assert.ok(r.ok);
  assert.deepEqual(texts(r.row), ['a:1 aquí', 'n:nuevo aquí', 'c:3 allí', 'm:nuevo allí']);
  assert.equal(r.row.title, 'T2');
});

test('mergePage: el mismo bloque cambiado en los dos lados no se junta (y lo mismo en los dos, sí)', () => {
  const base = page([['a', '1'], ['b', '2']]);
  assert.equal(mergePage(base, page([['a', 'x'], ['b', '2']]), page([['a', 'y'], ['b', '2']])).ok, false);
  assert.equal(mergePage(base, page([['a', '1'], ['b', '2']], { title: 'A' }), page([['a', '1'], ['b', '2']], { title: 'B' })).ok, false);
  const r = mergePage(base, page([['a', 'x'], ['b', '2']]), page([['a', 'x'], ['b', '2 allí']]));
  assert.ok(r.ok);
  assert.deepEqual(texts(r.row), ['a:x', 'b:2 allí']);
  // Borrado aquí y cambiado allí: no se puede saber qué querías
  assert.equal(mergePage(base, page([['b', '2']]), page([['a', 'y'], ['b', '2']])).ok, false);
});

test('mergePage: el orden del lado que reordenó, con lo nuevo del otro detrás de su bloque anterior', () => {
  const base = page([['a', '1'], ['b', '2'], ['c', '3']]);
  const mine = page([['c', '3'], ['a', '1'], ['b', '2']]);                    // aquí: c arriba
  const theirs = page([['a', '1'], ['n', 'nuevo'], ['b', '2'], ['c', '3']]);   // allí: uno nuevo tras a
  const r = mergePage(base, mine, theirs);
  assert.ok(r.ok);
  assert.deepEqual(r.row.blocks.map(b => b.id), ['c', 'a', 'n', 'b']);
  // Los dos reordenaron distinto: no
  assert.equal(mergePage(base, mine, page([['b', '2'], ['a', '1'], ['c', '3']])).ok, false);
});

test('fillRow y applyRowOps: lo creado, cambiado y borrado sin conexión, encima de lo cargado', () => {
  const r = fillRow('cards', { id: 'c9', deck_id: 'd1', fields: { q: 'x', a: 'y' } }, 'u', Date.parse('2026-11-18T10:00:00Z'));
  assert.equal(r.owner, 'u');
  assert.equal(r.type_id, 'basic');
  assert.equal(r.created_at, '2026-11-18T10:00:00.000Z');
  const d = { decks: [{ id: 'd1', name: 'A' }, { id: 'd2', name: 'B' }], cards: [{ id: 'c1', deck_id: 'd1' }, { id: 'c2', deck_id: 'd2', type_id: 'old' }] };
  const out = applyRowOps(d, [
    { op: 'ins', args: ['cards', [{ id: 'c9', deck_id: 'd1' }], '2026-11-18T10:00:00Z'] },
    { op: 'upd', args: ['decks', 'd1', { name: 'A2' }] },
    { op: 'retype', args: ['old', 'new'] },
    { op: 'del', args: ['decks', 'd2'] },
    { op: 'upd', args: ['cards', 'nada', { x: 1 }] },
  ], 'u');
  assert.deepEqual(out.decks.map(x => x.name), ['A2']);
  assert.deepEqual(out.cards.map(c => c.id), ['c1', 'c9']);
  assert.equal(d.decks[0].name, 'A', 'no cambia lo cargado');
});

test('applyDelta: lo cambiado sustituye, lo borrado se va (con sus preguntas y su progreso), y la marca más reciente', () => {
  const snap = { decks: [{ id: 'd1' }, { id: 'd2' }], cards: [{ id: 'c1', deck_id: 'd1', fields: { q: 'a' } }, { id: 'c2', deck_id: 'd2' }],
    progress: [{ card_id: 'c1', reps: 1 }, { card_id: 'c2', reps: 1 }], events: [{ id: 'e1', ts: '2026-11-17' }], folders: [], tags: [], types: [], pages: [], log: [], settings: { new_per_day: 15 } };
  const ch = { cards: [{ id: 'c1', deck_id: 'd1', fields: { q: 'b' }, srv_at: '2026-11-18T10:00:00Z' }], progress: [{ card_id: 'c1', reps: 2, srv_at: '2026-11-18T10:00:01Z' }],
    events: [{ id: 'e2', ts: '2026-11-18', srv_at: '2026-11-18T10:00:02Z' }], deletions: [{ tbl: 'decks', row_id: 'd2', srv_at: '2026-11-18T10:00:03Z' }], settings: { new_per_day: 20 } };
  const out = applyDelta(snap, ch);
  assert.deepEqual(out.decks.map(x => x.id), ['d1']);
  assert.deepEqual(out.cards.map(x => x.fields?.q), ['b']);
  assert.deepEqual(out.progress, [{ card_id: 'c1', reps: 2, srv_at: '2026-11-18T10:00:01Z' }]);
  assert.deepEqual(out.events.map(e => e.id), ['e1', 'e2']);
  assert.equal(out.settings.new_per_day, 20);
  assert.deepEqual(out.log, []);
  assert.equal(latestStamp(ch, '2026-11-01T00:00:00Z'), '2026-11-18T10:00:03Z');
  assert.equal(latestStamp({}, '2026-11-01T00:00:00Z'), '2026-11-01T00:00:00Z');
});
