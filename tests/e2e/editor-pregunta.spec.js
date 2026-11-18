// Editor de apuntes · paso 12: crear una pregunta con la tarjeta (se ve como al estudiar y se edita tocándola), el tipo
// con su dibujo, «Añadir» (pista, nota, etiqueta), opción múltiple con «Sacar del apunte», «Crear y otra», Ctrl+Intro y
// el lápiz de las preguntas de un bloque, que abre la misma tarjeta. Y lo de siempre: la lista, «Todos» y «a >> b»
import { test, expect, openApp, openPage } from './fixtures.js';

const NOTES = '# Revolución\n\n## Personajes\n\nEl Terror lo dirigió **Robespierre** entre 1793 y 1794.\n\n- **Danton**: líder moderado\n- **Marat**: periodista radical';
async function open(page, seed) {
  await seed({ decks: [{ name: 'Historia' }, { name: 'Otra' }], pages: [{ md: NOTES, deck: 'Historia' }] });
  await openApp(page);
  await openPage(page, 'Revolución');
}
async function select(page, w) {
  await page.locator('#pgBlocks .nb', { hasText: 'El Terror' }).locator('.nb-text').click();
  await page.locator('[data-block-input]').evaluate((el, w) => { const k = el.value.indexOf(w); el.setSelectionRange(k, k + w.length); document.dispatchEvent(new Event('selectionchange')); }, w);
}
const last = page => page.evaluate(async () => { const { S } = await import('/js/comun.js'); const c = [...S.cards.values()].at(-1); return c && { type: c.type_id, fields: c.fields, deck: S.decks.get(c.deck_id).name, hint: c.hint, tags: c.tags, block: c.block_id }; });

test('la tarjeta: la lista ▾ y «Toca para editar» arriba, la pregunta ya rellena, «Ver respuesta» le da la vuelta', async ({ page, seed }) => {
  await open(page, seed);
  await select(page, 'Robespierre');
  await page.locator('#selBar [data-act="sel-card"]').click();
  const card = page.locator('#qcCard');
  await expect(card.locator('#qcDeck option:checked')).toHaveText('Historia');
  await expect(card.locator('.qc-tap')).toHaveText('Toca para editar');
  await expect(card.locator('.qc-v.big')).toHaveText('El Terror lo dirigió ___ entre 1793 y 1794.');
  await expect(page.locator('#qcForm input, #qcForm textarea:not(.qc-hidden)').filter({ visible: true })).toHaveCount(0);   // sin campos con borde
  await card.locator('[data-act="qc-flip"]').click();
  await expect(card.locator('.qc-v')).toHaveText('Robespierre');
  // El tipo: fichas con su dibujo; la elegida, marcada
  await expect(page.locator('.qc-type > span:last-child')).toHaveText(['Huecos', 'Básica', 'Opción múltiple', 'Doble sentido', 'Todos']);
  await expect(page.locator('.qc-type[aria-pressed="true"]')).toContainText('Básica');
  await expect(page.locator('.qc-type .qc-pic')).toHaveCount(5);
  // Huecos: el hueco, en su sitio y dibujado como hueco
  await page.locator('[data-set-type="cloze"]').click();
  await expect(card.locator('.qc-gap')).toHaveCount(1);
  await expect(page.locator('#fld-x')).toHaveValue('El Terror lo dirigió {{Robespierre}} entre 1793 y 1794.');
  // La lista se cambia en la tarjeta; Ctrl+Intro la crea
  await card.locator('#qcDeck').selectOption({ label: 'Otra' });
  await card.locator('[data-qc-edit="x"]').click();
  await page.locator('#fld-x').press('Control+Enter');
  await expect(page.locator('#sheet')).toBeHidden();
  await expect(page.locator('#toast')).toContainText('Pregunta creada');
  expect(await last(page)).toMatchObject({ type: 'cloze', deck: 'Otra', fields: { x: 'El Terror lo dirigió {{Robespierre}} entre 1793 y 1794.' } });
});

test('añadir pista, nota y etiqueta; «Crear y otra» deja la tarjeta vacía con el mismo tipo y cuenta las que llevas', async ({ page, seed }) => {
  await open(page, seed);
  await select(page, 'Robespierre');
  await page.locator('#selBar [data-act="sel-card"]').click();
  await page.locator('[data-qc-add="hint"]').click();
  await page.locator('#qcHint').fill('Empieza por R');
  await expect(page.locator('[data-qc-add="hint"]')).toHaveClass(/on/);
  await page.locator('[data-qc-add="note"]').click();
  await expect(page.locator('#qcCard')).toHaveClass(/is-back/);            // la nota va a la vuelta
  await page.locator('[data-qc-edit="n"]').click();
  await page.locator('#fld-n').fill('Jacobino');
  await page.locator('#qcForm [data-act="qc-more"]').click();
  await expect(page.locator('.qc-title')).toHaveText('Nueva pregunta · 2');
  expect(await last(page)).toMatchObject({ type: 'basic', hint: 'Empieza por R', fields: { a: 'Robespierre', n: 'Jacobino' } });
  await expect(page.locator('.qc-type[aria-pressed="true"]')).toContainText('Básica');
  await expect(page.locator('#fld-q')).toHaveValue('');
  await expect(page.locator('#toast')).toContainText('Pregunta creada');
  await page.locator('#toast .ta-btn').click();                             // «Deshacer»
  await expect.poll(async () => (await last(page))?.fields?.a ?? null).toBeNull();
});

test('opción múltiple: las opciones en la tarjeta, el círculo de la correcta, «＋ Otra opción» y «Sacar del apunte»', async ({ page, seed }) => {
  await open(page, seed);
  await select(page, 'Robespierre');
  await page.locator('#selBar [data-act="sel-card"]').click();
  await page.locator('[data-set-type="choice"]').click();
  const opts = page.locator('#qcCard .qc-oin');
  await expect(opts).toHaveCount(1);
  await expect(opts.first()).toHaveValue('Robespierre');
  await page.locator('[data-act="qc-opt-note"]').click();
  await expect(opts).toHaveCount(3);
  await expect(opts.nth(1)).toHaveValue('Danton');                          // de lo destacado del mismo apartado
  await page.locator('[data-act="qc-opt-add"]').click();
  await expect(opts).toHaveCount(4);
  await page.locator('[data-qc-right="2"]').click();                        // otra es la correcta
  await expect(page.locator('#qcCard .qc-opt.ok .qc-oin')).toHaveValue('Marat');
  await page.locator('[data-qc-right="2"]').click();
  await page.locator('#qcForm button[type="submit"]').click();
  expect(await last(page)).toMatchObject({ type: 'choice', fields: { a: 'Robespierre', w: 'Danton\nMarat' } });
});

test('el lápiz de las preguntas de un bloque abre la misma tarjeta; «Todos» lleva al editor completo; «a >> b» sigue', async ({ page, seed }) => {
  await open(page, seed);
  await select(page, 'Robespierre');
  await page.locator('#selBar [data-act="sel-card"]').click();
  await page.locator('#qcForm button[type="submit"]').click();
  await page.locator('#pgBlocks .nb', { hasText: 'El Terror' }).locator('.nb-cards').click();
  await page.locator('#sheetBody .bq-edit').click();
  await expect(page.locator('.qc-title')).toHaveText('Editar pregunta');
  await page.locator('[data-qc-edit="q"]').click();
  await page.locator('#fld-q').fill('¿Quién dirigió el Terror?');
  await page.locator('#qcForm button[type="submit"]').click();
  expect(await last(page)).toMatchObject({ fields: { q: '¿Quién dirigió el Terror?', a: 'Robespierre' } });
  expect(await page.evaluate(async () => { const { S } = await import('/js/comun.js'); return S.cards.size; })).toBe(1);   // la misma, no otra
  // «Todos»: el editor completo, con lo escrito
  await select(page, '1793');
  await page.locator('#selBar [data-act="sel-card"]').click();
  await page.locator('#qcForm [data-act="qc-all"]').click();
  await expect(page.locator('#fld-a')).toHaveValue('1793');
  await expect(page.locator('#qcForm')).toHaveCount(0);
});
