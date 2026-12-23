// La letra de Eva: Mi Letra Script en el título de la pantalla y Mi Letra en lo demás que va a mano, las dos cargadas
import { test, expect, openApp, nav } from './fixtures.js';

test('títulos en Mi Letra Script y apartados en Mi Letra, con sus archivos cargados', async ({ page }) => {
  await openApp(page);
  await nav(page, 'Explorar');
  const font = sel => page.locator(sel).first().evaluate(el => getComputedStyle(el).fontFamily.split(',')[0].replace(/["']/g, ''));
  expect(await font('.ex-title h1')).toBe('Mi Letra Script');
  expect(await font('.ex-note')).toBe('Mi Letra');
  await expect.poll(() => page.evaluate(() => [...document.fonts].filter(f => /Mi Letra/.test(f.family) && f.status === 'loaded').length)).toBe(2);
});
