// Sincronizar entre dos dispositivos con la misma cuenta (una nube simulada que se comporta como la base de datos,
// ver nube-db.js): crear sin conexión, el mismo cambio en los dos, el progreso, un apunte cambiado en los dos y
// pedir al abrir solo lo que ha cambiado. Con y sin la versión 13 de schema.sql
import { test, expect, createDeck } from './fixtures.js';
import { mockCloud, openCloud } from './nube.js';

const C1 = 'c0000001-0000-4000-8000-000000000001';
const LOCAL_CONFIG_SKIP = ['flaski-intro-done', 'flaski-news-seen', 'flaski-ja-intro'];

// El otro dispositivo: otro navegador (otra copia, otra cola) con la misma cuenta y la misma nube
async function device(browser, info, srv, dev) {
  const context = await browser.newContext({ ...info.project.use, baseURL: info.project.use.baseURL, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.addInitScript(keys => { try { localStorage.setItem(keys[0], '1'); localStorage.setItem(keys[1], 'never'); localStorage.setItem(keys[2], 'never'); } catch {} }, LOCAL_CONFIG_SKIP);
  await page.route('https://cdn.jsdelivr.net/**', r => r.abort());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await mockCloud(page, { db: true, srv, dev });
  await openCloud(page);
  return { page, context, errors };
}
// Sin red / con red, en ese dispositivo
async function offline(srv, dev, context, off) {
  srv.off[dev] = off;
  await context.setOffline(off);
}
// La app pasa a segundo plano (se guarda su copia) y vuelve al cabo de un rato: trae lo de la nube
async function hide(page) {
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(300);
}
async function awayAndBack(page) {
  await hide(page);
  await page.evaluate(() => {
    const real = Date.now.bind(Date); Date.now = () => real() + 5 * 60e3;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}
const S = (page, fn, arg) => page.evaluate(async ([f, a]) => { const { S } = await import('/js/comun.js'); const api = await import('/js/api.js'); return new Function('S', 'api', 'a', `return (async () => { ${f} })()`)(S, api, a); }, [fn, arg]);
const deckNames = page => S(page, 'return [...S.decks.values()].map(d => d.name).sort()');
const row = (srv, t, id) => srv.tables[t].find(r => r.id === id);

test('sin conexión se crean listas y preguntas; llegan al volver la red y el otro dispositivo las trae', async ({ page, context, browser }, info) => {
  const srv = await mockCloud(page, { db: true, dev: 'A' });
  await openCloud(page);
  const B = await device(browser, info, srv, 'B');
  await offline(srv, 'A', context, true);
  await createDeck(page, 'Sin red');
  await S(page, 'const d = [...S.decks.values()].find(x => x.name === "Sin red"); for (const c of await api.createCards(["uno", "dos"].map(q => ({ deck_id: d.id, owner: S.uid, front: q, back: "x", type_id: "basic", template: "t1", fields: { q, a: "x" } })))) S.cards.set(c.id, c);');
  await expect(page.locator('#net')).toContainText('por enviar');
  expect(srv.tables.decks.map(d => d.name)).not.toContain('Sin red');
  // Al volver la red llega todo, en orden (la lista antes que sus preguntas)
  await offline(srv, 'A', context, false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(page.locator('#net')).toBeHidden();
  const deck = srv.tables.decks.find(d => d.name === 'Sin red');
  expect(deck).toBeTruthy();
  expect(srv.tables.cards.filter(c => c.deck_id === deck.id).map(c => c.fields.q).sort()).toEqual(['dos', 'uno']);
  // El otro dispositivo, al volver a la app, pide solo lo cambiado y lo trae
  srv.gets = [];
  await awayAndBack(B.page);
  await expect.poll(() => deckNames(B.page)).toEqual(['Sin red', 'Turco en la nube']);
  expect(srv.gets.some(g => g.startsWith('cards') && g.includes('srv_at=gt.'))).toBe(true);
  expect(srv.gets.some(g => g.startsWith('cards') && !g.includes('srv_at') && !g.includes('limit=1'))).toBe(false);
  expect(B.errors).toEqual([]);
  await B.context.close();
});

test('la misma pregunta cambiada en los dos: gana lo más reciente aunque llegue después, y lo que solo cambió uno se junta', async ({ page, context, browser }, info) => {
  const srv = await mockCloud(page, { db: true, dev: 'A' });
  await openCloud(page);
  const B = await device(browser, info, srv, 'B');
  // En el móvil, sin red: la pregunta y la pista
  await offline(srv, 'A', context, true);
  await S(page, 'const c = await api.updateCard(a, { fields: { q: "ev (móvil)", a: "casa" }, hint: "pista del móvil" }); S.cards.set(c.id, c);', C1);
  // Después, en el ordenador (con red): solo la pregunta
  await page.waitForTimeout(20);
  await S(B.page, 'const c = await api.updateCard(a, { fields: { q: "ev (ordenador)", a: "casa" } }); S.cards.set(c.id, c);', C1);
  expect(row(srv, 'cards', C1).fields.q).toBe('ev (ordenador)');
  // El móvil recupera la red: la pregunta del ordenador se queda (es más reciente); la pista del móvil llega
  await offline(srv, 'A', context, false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect.poll(() => row(srv, 'cards', C1).hint).toBe('pista del móvil');
  expect(row(srv, 'cards', C1).fields.q).toBe('ev (ordenador)');
  // …y el móvil lo dice y lo pone en pantalla
  await expect(page.locator('#toast')).toContainText('otro dispositivo');
  await expect.poll(() => S(page, 'return S.cards.get(a).fields.q', C1)).toBe('ev (ordenador)');
  await B.context.close();
});

test('el progreso: vale lo respondido más tarde aunque llegue antes', async ({ page, context, browser }, info) => {
  const srv = await mockCloud(page, { db: true, dev: 'A' });
  await openCloud(page);
  const B = await device(browser, info, srv, 'B');
  const prog = interval => `const now = Date.now(); api.saveProgress(S.uid, a, { reps: 1, interval: ${interval}, ease: 2.5, lapses: 0, due: now + ${interval} * 864e5, firstSeen: now, last: now });`;
  await offline(srv, 'A', context, true);
  await S(page, prog(1), C1);                      // el móvil, sin red: 1 día
  await page.waitForTimeout(20);
  await S(B.page, prog(10), C1);                   // el ordenador, después: 10 días
  await expect.poll(() => srv.tables.progress.find(p => p.card_id === C1)?.interval).toBe(10);
  await offline(srv, 'A', context, false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(page.locator('#net')).toBeHidden();
  expect(srv.tables.progress.find(p => p.card_id === C1).interval).toBe(10);
  await B.context.close();
});

const PAGE = 'a0000000-0000-4000-8000-000000000001';
const blocks = (...t) => t.map((text, i) => ({ id: 'b' + i, type: 'p', text }));
async function editBlock(page, i, text) {
  await page.evaluate(async ([id, i, text]) => {
    const { S } = await import('/js/comun.js'); const { savePageSoon } = await import('/js/pantallas/apuntes.js');
    const p = S.pages.get(id); p.blocks[i] = { ...p.blocks[i], text }; savePageSoon(p, 0);
  }, [PAGE, i, text]);
}
const pageTexts = srv => row(srv, 'pages', PAGE).blocks.map(b => b.text);

test('un apunte cambiado en los dos dispositivos, en partes distintas, se junta sin copia; en la misma parte, copia', async ({ page, context, browser }, info) => {
  const srv = await mockCloud(page, { db: true, dev: 'A' });
  srv.tables.pages.push({ id: PAGE, owner: srv.tables.decks[0].owner, title: 'Tema 1', icon: '', deck_id: null, folder_id: null, tags: [], blocks: blocks('uno', 'dos', 'tres'), created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', srv_at: '2026-01-01T00:00:00Z' });
  await openCloud(page);
  const B = await device(browser, info, srv, 'B');
  await offline(srv, 'A', context, true);
  await editBlock(page, 0, 'uno (móvil)');
  await editBlock(B.page, 2, 'tres (ordenador)');
  await expect.poll(() => pageTexts(srv)).toEqual(['uno', 'dos', 'tres (ordenador)']);
  await offline(srv, 'A', context, false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect.poll(() => pageTexts(srv)).toEqual(['uno (móvil)', 'dos', 'tres (ordenador)']);
  expect(srv.tables.pages).toHaveLength(1);
  await expect.poll(() => page.evaluate(async id => (await import('/js/comun.js')).S.pages.get(id).blocks.map(b => b.text), PAGE)).toEqual(['uno (móvil)', 'dos', 'tres (ordenador)']);
  // Ahora los dos cambian la misma parte: lo del móvil va a una copia, como siempre
  await awayAndBack(B.page);
  await offline(srv, 'A', context, true);
  await editBlock(page, 1, 'dos (móvil)');
  await expect.poll(() => B.page.evaluate(async id => (await import('/js/comun.js')).S.pages.get(id).blocks[0].text, PAGE)).toBe('uno (móvil)');
  await editBlock(B.page, 1, 'dos (ordenador)');
  await expect.poll(() => pageTexts(srv)[1]).toBe('dos (ordenador)');
  await offline(srv, 'A', context, false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect.poll(() => srv.tables.pages.length).toBe(2);
  expect(pageTexts(srv)[1]).toBe('dos (ordenador)');
  expect(srv.tables.pages.find(p => p.id !== PAGE).title).toContain('copia de este dispositivo');
  await B.context.close();
});

test('al abrir se pide solo lo cambiado: lo borrado en otro dispositivo se va y la papelera sigue ahí', async ({ page, browser }, info) => {
  const srv = await mockCloud(page, { db: true, dev: 'A' });
  await openCloud(page);
  // Una lista a la papelera aquí
  await S(page, 'const d = await api.createDeck({ owner: S.uid, name: "A la papelera" }); S.decks.set(d.id, { tags: [], ...d }); const { trashItem } = await import("/js/pantallas/papelera.js"); await trashItem("deck", d.id);');
  const B = await device(browser, info, srv, 'B');
  // En el otro: borra una pregunta y crea una lista
  await S(B.page, 'await api.deleteCard(a); S.cards.delete(a); const d = await api.createDeck({ owner: S.uid, name: "Del ordenador" }); S.decks.set(d.id, d);', C1);
  expect(row(srv, 'cards', C1)).toBeUndefined();
  await hide(page);
  srv.gets = [];
  await page.reload();
  await expect.poll(() => deckNames(page)).toEqual(['Del ordenador', 'Turco en la nube']);
  expect(srv.gets.filter(g => g.startsWith('cards')).every(g => g.includes('srv_at=gt.') || g.includes('limit=1'))).toBe(true);
  expect(await S(page, 'return S.cards.has(a)', C1)).toBe(false);
  expect(await S(page, 'return S.cards.size')).toBe(2);
  expect(await S(page, 'return [...S.trash.values()].map(e => e.item.name)')).toEqual(['A la papelera']);
  await B.context.close();
});

test('sin la versión 13 de la base de datos: crear sin conexión funciona y al abrir se carga todo, como antes', async ({ page, context }) => {
  const srv = await mockCloud(page, { db: true, v13: false, dev: 'A' });
  await openCloud(page);
  await offline(srv, 'A', context, true);
  await createDeck(page, 'Sin red');
  await offline(srv, 'A', context, false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect.poll(() => srv.tables.decks.map(d => d.name)).toContain('Sin red');
  await hide(page);
  srv.gets = [];
  await page.reload();
  await expect.poll(() => deckNames(page)).toEqual(['Sin red', 'Turco en la nube']);
  expect(srv.gets.some(g => g.includes('srv_at'))).toBe(false);
  expect(srv.gets.some(g => g.startsWith('cards'))).toBe(true);
});

test('lo creado y cambiado sin conexión no desaparece al recargar antes de que llegue a la nube', async ({ page, context }) => {
  const srv = await mockCloud(page, { db: true, dev: 'A' });
  await openCloud(page);
  await offline(srv, 'A', context, true);
  await S(page, 'const d = await api.createDeck({ owner: S.uid, name: "Sin red" }); S.decks.set(d.id, { tags: [], ...d }); for (const c of await api.createCards([{ deck_id: d.id, owner: S.uid, front: "q", back: "a", type_id: "basic", template: "t1", fields: { q: "nueva", a: "a" } }])) S.cards.set(c.id, c); const c = await api.updateCard(a, { hint: "pista" }); S.cards.set(c.id, c);', C1);
  // La red vuelve y la app se recarga en el acto: los datos llegan antes de que se envíe lo pendiente
  await offline(srv, 'A', context, false);
  await page.reload();
  await expect.poll(() => deckNames(page)).toEqual(['Sin red', 'Turco en la nube']);
  expect(await S(page, 'return [...S.cards.values()].some(c => c.fields?.q === "nueva") && S.cards.get(a).hint', C1)).toBe('pista');
  await expect.poll(() => srv.tables.decks.map(d => d.name)).toContain('Sin red');
  await expect.poll(() => row(srv, 'cards', C1).hint).toBe('pista');
});
