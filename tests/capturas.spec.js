// Fotografía las pantallas que se enseñan en la presentación de bienvenida, en claro y en oscuro.
import { test, expect, openApp, openDeck, openPage, nav, newCard } from './e2e/fixtures.js';

const OUT = new URL('../img/onboarding/', import.meta.url);
async function shot(page, name, scheme) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    document.querySelector('#toast').hidden = true;
    document.querySelector('.swipe-hints')?.remove();
  });
  await page.addStyleTag({ content: '#banner{display:none!important}' });   // el aviso del modo local
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
  await page.screenshot({ path: new URL(`${name}-${scheme}.jpg`, OUT).pathname.replace(/^\/([A-Z]:)/, '$1'), type: 'jpeg', quality: 82 });
}

for (const scheme of ['light', 'dark']) {
  test.describe(scheme, () => {
    test.use({ colorScheme: scheme });

    test('estudiar', async ({ page, seed }) => {
      await seed({ builtin: ['Japonés · Demo de Flaski'] });
      await openApp(page);
      await page.evaluate(async () => {
        const { S } = await import('/js/comun.js'); const { startSession } = await import('/js/pantallas/estudio.js');
        const all = [...S.cards.values()], c = all.find(c => /学校/.test(c.fields.w || '') && c.template === 't1');
        startSession(c.deck_id, { ids: [c.id, ...all.filter(x => x !== c).slice(0, 13).map(x => x.id)] });
      });
      await page.locator('[data-act="reveal"]').click();
      await expect(page.locator('[data-grade="3"]')).toBeVisible();
      await shot(page, 'estudiar', scheme);
    });

    test('tipos', async ({ page, seed }) => {
      await seed({ decks: [{ name: 'Alemán', lang: 'de-DE' }] });
      await openApp(page);
      await openDeck(page, 'Alemán');
      await newCard(page);
      await page.locator('[data-act="pick-type"]').click();
      await expect(page.locator('#typePicker')).toBeVisible();
      await shot(page, 'tipos', scheme);
    });

    test('apuntes', async ({ page, seed }) => {
      await seed({ decks: [{ name: 'Historia' }], pages: [{ deck: 'Historia', md: '# Revolución francesa\n\n## Fechas clave\n\nLa toma de la Bastilla, el 14 de julio de 1789, marca el inicio de la revolución.\n\n## Personajes\n\nRobespierre lideró el periodo del Terror.\n\n| Año | Hecho |\n|---|---|\n| 1789 | Toma de la Bastilla |\n| 1793 | Comienza el Terror |' }] });
      await openApp(page);
      // Una pregunta en cada apartado: una que ya te sabes y otra que te cuesta, para que se vean los colores
      await page.evaluate(async () => {
        const api = await import('/js/api.js'); const { S } = await import('/js/comun.js');
        const p = [...S.pages.values()][0], now = Date.now(), DAY = 864e5;
        const at = re => p.blocks.find(b => re.test(b.text) && b.type === 'p').id;
        for (const [q, a, re, prog] of [['¿Año de la toma de la Bastilla?', '1789', /Bastilla/, { reps: 6, interval: 40, ease: 2.6, lapses: 0, due: now + 30 * DAY }], ['¿Quién lideró el Terror?', 'Robespierre', /Robespierre/, { reps: 5, interval: 1, ease: 1.5, lapses: 4, due: now - DAY }]]) {
          const [c] = await api.createCards([{ deck_id: p.deck_id, owner: S.uid, front: q, back: a, type_id: 'basic', template: 't1', fields: { q, a }, page_id: p.id, block_id: at(re) }]);
          S.cards.set(c.id, c); S.progress.set(c.id, { stability: prog.interval, difficulty: 5, last: now - DAY, first_seen: now - 60 * DAY, ...prog });
        }
      });
      await openPage(page, 'Revolución francesa');
      await shot(page, 'apuntes', scheme);
    });

    test('ia', async ({ page }) => {
      await openApp(page);
      await nav(page, 'Biblioteca');
      await page.locator('#main [data-act="import-menu"]').click();
      await page.locator('#sheetBody [data-act="paste"]').click();
      await page.locator('#pasteText').fill(JSON.stringify({
        format: 'flaski-notes', version: 1, name: 'Inglés · Viajes', lang: 'en-GB',
        notes: [
          { type: 'vocab', fields: { w: 'boarding pass', t: 'tarjeta de embarque' } },
          { type: 'vocab', fields: { w: 'luggage', t: 'equipaje' } },
          { type: 'cloze', fields: { x: 'Could you {{help}} me with my bags?' } },
          { type: 'vocab', fields: { w: 'delay', t: 'retraso' } },
        ],
      }, null, 2));
      await page.getByRole('button', { name: 'Ver vista previa' }).click();
      await expect(page.locator('#sheetBody')).toContainText('7 preguntas');
      await shot(page, 'ia', scheme);
    });
  });
}
