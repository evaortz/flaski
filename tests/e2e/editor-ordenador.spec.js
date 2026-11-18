// Editor de apuntes · pasos 9 y 10: en el ordenador, la cabecera en una fila y la barra flotante con el tipo del bloque
// (que abre «Convertir en» como desplegable); en oscuro, los azules claros, los colores del texto y la barra azul igual
import { test, expect, openApp, openPage } from './fixtures.js';

const NOTES = '# Física\n\nLa energía es igual a masa por c al cuadrado.\n\n## Unidades\n\nEl julio mide la energía.';
async function open(page, seed) {
  await seed({ decks: [{ name: 'Física' }], pages: [{ md: NOTES, deck: 'Física' }] });
  await openApp(page);
  await openPage(page, 'Física');
}

test('ordenador: ruta, Leer · Escribir · Repasar, deshacer, «…» y «Estudiar» en una fila @ambos', async ({ page, seed, isMobile }) => {
  test.skip(isMobile, 'en el móvil el selector va bajo el título');
  await open(page, seed);
  const top = page.locator('.pg-top');
  await expect(top.locator('.crumbs')).toBeVisible();
  await expect(top.locator('.pg-mode')).toBeVisible();
  await expect(page.locator('.pg-head .pg-mode')).toHaveCount(0);
  const ys = await top.locator(':scope > :is(.crumbs, .pg-mode, .pg-hist, .pg-more)').evaluateAll(els => els.filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
  expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(6);        // todo en la misma fila
});

test('ordenador: la barra flotante empieza por el tipo del bloque, que abre «Convertir en» como desplegable @ambos', async ({ page, seed, isMobile }) => {
  test.skip(isMobile, 'en el móvil, el tipo va en la barra del teclado');
  await open(page, seed);
  await page.locator('#pgBlocks .nb', { hasText: 'El julio' }).locator('.nb-text').click();
  await page.locator('[data-block-input]').evaluate(el => { const k = el.value.indexOf('julio'); el.setSelectionRange(k, k + 5); document.dispatchEvent(new Event('selectionchange')); });
  const bar = page.locator('#selBar');
  await expect(bar).toHaveClass(/float/);
  expect(await bar.evaluate(el => getComputedStyle(el).borderRadius)).toBe('14px');
  await expect(bar.locator('.sb-type')).toContainText('Texto');
  await bar.locator('.sb-type').click();
  const pn = page.locator('#cvPanel');
  await expect(pn).toHaveClass(/is-drop/);
  await expect(pn.locator('.cv-h')).toHaveText('Convertir este texto en');
  const [b, p] = [await bar.boundingBox(), await pn.boundingBox()];
  expect(p.y).toBeGreaterThan(b.y + b.height - 1);                          // debajo de la barra
  expect(p.width).toBeGreaterThanOrEqual(390);
  await pn.locator('[data-convert="h2"]').click();
  await expect(pn).toBeHidden();
  await expect(page.locator('#pgBlocks .nb', { hasText: 'El julio' })).toHaveClass(/nb-h2/);
});

test('oscuro: azules claros para lo que era azul sobre blanco; la barra azul y el botón principal no cambian; colores del texto más claros', async ({ page, seed }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page, seed);
  await page.locator('#pgBlocks .nb', { hasText: 'El julio' }).locator('.nb-text').click();
  await page.locator('[data-block-input]').evaluate(el => { const k = el.value.indexOf('julio'); el.setSelectionRange(k, k + 5); document.dispatchEvent(new Event('selectionchange')); });
  const st = await page.evaluate(() => {
    const cs = s => getComputedStyle(document.querySelector(s));
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    return { more: cs('.pg-top .pg-more').color, bar: cs('#selBar').backgroundColor, red: getComputedStyle(document.documentElement).getPropertyValue('--c-red').trim(), accent };
  });
  expect(st.red).toBe('#F07A76');
  expect(st.more).not.toBe(st.bar);                                          // el «…» ya no es el azul de la barra
  const lum = c => { const [r, g, b] = c.match(/\d+/g).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  expect(ratio(st.more, bg)).toBeGreaterThanOrEqual(4.5);                    // se lee sobre el fondo oscuro
  expect(ratio('rgb(255, 255, 255)', st.bar)).toBeGreaterThanOrEqual(4.5);  // blanco sobre la barra azul
});
