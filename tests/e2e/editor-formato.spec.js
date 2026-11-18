// Editor de apuntes · paso 4: con texto seleccionado, la barra (B, I, la «A» con el último color, «…» y
// «Hueco | ＋ Pregunta») y el panel de formato con los estilos nuevos
import { test, expect, openApp, openPage, pageMenu } from './fixtures.js';

const NOTES = '# Física\n\nLa energía es igual a masa por c al cuadrado.\n\n## 東京\n\n東京に行きます。';
const ed = page => page.locator('[data-block-input]');
const blockWith = (page, t) => page.locator('#pgBlocks .nb', { hasText: t }).first();
async function select(page, t, w) {
  const open = await ed(page).count() && await ed(page).evaluate((el, t) => el.value.includes(t) || (t === 'La energía' && el.value.startsWith('La ')), t);
  if (!open) await blockWith(page, t).locator('.nb-text').click();
  await ed(page).evaluate((el, w) => { const k = el.value.indexOf(w); el.setSelectionRange(k, k + w.length); document.dispatchEvent(new Event('selectionchange')); }, w);
  await expect(page.locator('#selBar')).toBeVisible();
}
const panelBtn = async (page, k, extra = '') => {
  await page.locator('#selBar .sb-fmt [data-act="fmt-panel"]').click();
  await expect(page.locator('#fmtPanel')).toBeVisible();
  await page.locator(`#fmtPanel [data-nfmt="${k}"]${extra}`).click();
};
const value = page => ed(page).evaluate(el => el.value);
async function open(page, seed) {
  await seed({ pages: [{ md: NOTES }] });
  await openApp(page);
  await openPage(page, 'Física');
}

test('la barra: B, I, la «A» con el último color, «…» y la pastilla «Hueco | ＋ Pregunta» @ambos', async ({ page, seed }) => {
  await open(page, seed);
  await select(page, 'La energía', 'energía');
  const bar = page.locator('#selBar');
  await expect(bar.locator('.sb-fmt > *')).toHaveCount(4);
  await expect(bar.locator('.sb-pill button')).toHaveText(['Hueco', '＋ Pregunta']);
  await bar.locator('.sb-color').click();                                  // la «A»: rojo, de entrada
  expect(await value(page)).toBe('La <span style="color:red">energía</span> es igual a masa por c al cuadrado.');
  await select(page, 'La energía', 'masa');
  await panelBtn(page, 'color', '[data-color="blue"]');
  await expect(page.locator('#fmtPanel')).toBeHidden();
  await select(page, 'La energía', 'cuadrado');
  await expect(bar.locator('.sb-color')).toHaveAttribute('data-color', 'blue');   // recuerda el último
  await bar.locator('.sb-color').click();
  expect(await value(page)).toContain('<span style="color:blue">cuadrado</span>');
});

test('el panel de formato: Estilo, Quitar formato, «?», grupos con su nombre y los estilos nuevos @ambos', async ({ page, seed }) => {
  await open(page, seed);
  await select(page, 'La energía', 'energía');
  await page.locator('#selBar .sb-fmt [data-act="fmt-panel"]').click();
  const pn = page.locator('#fmtPanel');
  await expect(pn.locator('.fp-head')).toContainText('Estilo');
  await expect(pn.locator('.fp-clear')).toHaveText('Quitar formato');
  await expect(pn.locator('.fp-it small')).toHaveText(['Negrita', 'Cursiva', 'Subrayado', 'Tachado', 'Código', 'Fórmula', 'Exponente', 'Subíndice',
    'Enlace web', 'Enlace a apunte', 'Etiqueta', 'Nota al pie', 'Comentario', 'Furigana']);
  await expect(pn.locator('[data-nfmt="color"]')).toHaveCount(10);
  await expect(pn.locator('[data-nfmt="bg"]')).toHaveCount(10);
  await expect(page.locator('#selBar .sb-kb')).toContainText('Formato');      // la barra: volver al teclado, «Formato» y la pastilla
  await pn.locator('[data-nfmt="sup"]').click();
  expect(await value(page)).toBe('La <sup>energía</sup> es igual a masa por c al cuadrado.');
  await select(page, 'La energía', 'masa');
  await panelBtn(page, 'sub');
  await select(page, 'La energía', 'igual');
  await panelBtn(page, 'fx');
  await select(page, 'La energía', 'cuadrado');
  await panelBtn(page, 'tag');
  expect(await value(page)).toBe('La <sup>energía</sup> es $igual$ a <sub>masa</sub> por c al #cuadrado.');
  // Quitar formato
  await select(page, 'La energía', 'igual');
  await panelBtn(page, 'clear');
  expect(await value(page)).toBe('La <sup>energía</sup> es igual a <sub>masa</sub> por c al #cuadrado.');
  // Comentario: se ve al escribir; en Leer y al exportar, no
  await select(page, 'La energía', 'por c');
  await panelBtn(page, 'cm');
  expect(await value(page)).toContain('%%por c%%');
  await page.keyboard.press('Escape');
  const first = page.locator('#pgBlocks .nb').first();   // (con marcas ocultas, «La energía» ya no va seguido en su texto)
  await expect(first.locator('.cm')).toBeVisible();
  await page.locator('.pg-mode [data-mode="read"]').click();
  await expect(first.locator('.cm')).toBeHidden();
  const md = await page.evaluate(async () => { const { S } = await import('/js/comun.js'); const { pageToMarkdown } = await import('/js/pages.js'); return pageToMarkdown([...S.pages.values()][0]); });
  expect(md).not.toContain('por c');
  // Furigana: solo con kanji; deja el cursor entre los corchetes
  await page.locator('.pg-pencil').click();
  await select(page, '東京に', '東京');
  await panelBtn(page, 'ruby');
  await page.keyboard.type('とうきょう');
  expect(await value(page)).toBe('東京[とうきょう]に行きます。');
});

test('nota al pie y enlace a otro apunte desde el panel; el «?» abre «Formato y atajos» en Formato', async ({ page, seed }) => {
  await open(page, seed);
  await select(page, 'La energía', 'cuadrado');
  await panelBtn(page, 'fn');
  expect(await value(page)).toContain('cuadrado[^1]');
  await page.keyboard.press('Escape');
  await expect(page.locator('#pgBlocks .nb').last()).toContainText('[^1]:');   // su texto, al final
  await expect(page.locator('#pgBlocks .nb').first().locator('sup.fn')).toHaveText('1');
  await select(page, 'La energía', 'masa');
  await panelBtn(page, 'wiki');
  expect(await value(page)).toContain('[[masa]]');
  await select(page, 'La energía', 'igual');
  await page.locator('#selBar .sb-fmt [data-act="fmt-panel"]').click();
  await page.locator('#fmtPanel [data-act="fmt-help"]').click();
  await expect(page.locator('[data-help-tab="formato"]')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('[data-help-sec="formato"]')).toContainText('Exponente');
  await expect(page.locator('[data-help-sec="formato"]')).toContainText('%%nota para mí%%');
});
