// Editor de apuntes · paso 6: una pastilla «● N» por bloque (el punto, del peor estado) que abre sus preguntas con cuándo
// vuelven, «Estudiar estas N» y «＋ Otra»; en Leer, tocar un título enseña las de su apartado
import { test, expect, openApp, openPage } from './fixtures.js';

const NOTES = '# Revolución\n\n## Fechas\n\nLa Bastilla cayó en 1789 y el Terror empezó en 1793.\n\n## Personajes\n\nRobespierre lideró el Terror.';
async function cloze(page, t, w) {
  await page.locator('#pgBlocks .nb', { hasText: t }).first().locator('.nb-text').click();
  await page.locator('[data-block-input]').evaluate((el, w) => { const k = el.value.indexOf(w); el.setSelectionRange(k, k + w.length); document.dispatchEvent(new Event('selectionchange')); }, w);
  await page.locator('#selBar [data-act="sel-cloze"]').click();
  await expect(page.locator('#toast')).toContainText('Hueco creado');
}

test('la pastilla de un bloque: sus preguntas con su estado y cuándo vuelven, «Estudiar estas 2» y «＋ Otra»', async ({ page, seed }) => {
  await seed({ decks: [{ name: 'Historia' }], pages: [{ md: NOTES, deck: 'Historia' }] });
  await openApp(page);
  await openPage(page, 'Revolución');
  await cloze(page, 'La Bastilla', '1789');
  await cloze(page, 'La Bastilla', '1793');
  const para = page.locator('#pgBlocks .nb', { hasText: 'La Bastilla' }).first();
  await expect(para.locator('.nb-cards')).toHaveText('2');
  await expect(para.locator('.nb-cards')).toHaveClass(/st-new/);           // sin estudiar: el punto azul claro
  expect(await para.locator('.nb-cards i').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(158, 212, 255)');
  await para.locator('.nb-cards').click();
  const sh = page.locator('#sheetBody');
  await expect(sh.locator('h2')).toHaveText('Preguntas de esta parte');
  await expect(sh.locator('.bq')).toHaveCount(2);
  await expect(sh.locator('.bq small').first()).toHaveText('Sin estudiar');
  await expect(sh.locator('.bq-edit')).toHaveCount(2);
  await expect(sh.locator('[data-act="bq-more"]')).toHaveText('＋ Otra');
  await expect(sh.locator('[data-start]')).toHaveText('Estudiar estas 2');
  await sh.locator('[data-start]').click();
  await expect(page.locator('.studybar .left')).toContainText('pregunta 1 de 2');
});

test('en Leer, tocar un título con preguntas enseña las de su apartado y «Estudiar este apartado»', async ({ page, seed }) => {
  await seed({ decks: [{ name: 'Historia' }], pages: [{ md: NOTES, deck: 'Historia' }] });
  await openApp(page);
  await openPage(page, 'Revolución');
  await cloze(page, 'Robespierre', 'Robespierre');
  await page.keyboard.press('Escape');
  await page.locator('.pg-mode [data-mode="read"]').click();
  await page.locator('#pgBlocks .nb-h2', { hasText: 'Personajes' }).locator('.nb-text').click();
  await expect(page.locator('#sheetBody h2')).toHaveText('Personajes');
  await expect(page.locator('#sheetBody .bq')).toHaveCount(1);
  await expect(page.locator('#sheetBody [data-start]')).toHaveText('Estudiar este apartado');
  // Un título sin preguntas no hace nada
  await page.locator('#sheetBody').press('Escape');
  await page.locator('#pgBlocks .nb-h2', { hasText: 'Fechas' }).locator('.nb-text').click();
  await expect(page.locator('#sheet')).toBeHidden();
});
