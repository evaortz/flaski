// Editor de apuntes · pasos 2 y 3: mientras escribes, la barra de arriba (deshacer, rehacer, «Guardado», «…») y la barra
// azul sobre el teclado (el tipo del bloque, sus herramientas, «＋ Pregunta», «Hecho»); «Convertir en», «Todos los
// bloques», el cambio rápido, la pista de la primera vez, el bloque activo y las flechas
import { test, expect, openApp, openPage } from './fixtures.js';

test.skip(({ isMobile }) => !isMobile, 'la barra sobre el teclado es del móvil');

const NOTES = `# Tema

Primera idea del tema.

- Un punto de la lista

| A | B |
| --- | --- |
| 1 | 2 |

\`\`\`
x = 1
\`\`\``;
// El teclado del móvil «abierto»: la app lo nota porque la parte visible de la pantalla encoge
const keyboard = page => page.addInitScript(() => { try { Object.defineProperty(window.visualViewport, 'height', { get: () => 380 }); } catch {} });
const blockWith = (page, t) => page.locator('#pgBlocks .nb', { hasText: t }).first();
const bar = page => page.locator('#kbBar');
async function open(page, seed) {
  await keyboard(page);
  await seed({ decks: [{ name: 'Tema' }], pages: [{ md: NOTES, deck: 'Tema' }] });
  await openApp(page);
  await openPage(page, 'Tema');
}
const typeOf = (page, t) => blockWith(page, t).evaluate(el => el.className.split(' ')[1].slice(3));

test('escribiendo: arriba deshacer, rehacer, «Guardado» y «…»; abajo el tipo, «＋ Pregunta» y «Hecho»; la pista sale una vez', async ({ page, seed }) => {
  await open(page, seed);
  await blockWith(page, 'Primera idea').locator('.nb-text').click();
  await page.keyboard.type(' Más.');
  const top = page.locator('.pg-top');
  await expect(top.locator('[data-act="pg-undo"]')).toBeVisible();
  await expect(top.locator('[data-act="pg-redo"]')).toBeDisabled();     // en gris hasta que deshaces
  await expect(top.locator('.pg-study')).toBeHidden();
  await expect(top.locator('#pgSaved')).toBeVisible();
  await expect(page.locator('#nav')).toBeHidden();                       // sin la barra de la app
  await expect(bar(page)).toBeVisible();
  await expect(bar(page).locator('.kb-type')).toHaveText(/Texto/);
  await expect(bar(page).locator('[data-act="kb-card"]')).toHaveText('＋ Pregunta');
  await expect(bar(page).locator('.kb-done')).toHaveText('Hecho');
  // El bloque activo, con fondo (sin borde)
  const bg = await blockWith(page, 'Primera idea').evaluate(el => getComputedStyle(el, '::after').backgroundColor);
  expect(bg).not.toBe('rgba(0, 0, 0, 0)');
  // La pista, una sola vez
  await expect(bar(page).locator('.kb-tip')).toContainText('Toca para cambiar el tipo de bloque');
  await bar(page).locator('[data-act="kb-tip-ok"]').click();
  await expect(bar(page).locator('.kb-tip')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#main :is(.spin, .skel)')).toHaveCount(0);
  await openPage(page, 'Tema');
  await blockWith(page, 'Primera idea').locator('.nb-text').click();
  await expect(bar(page).locator('.kb-type')).toBeVisible();
  await expect(bar(page).locator('.kb-tip')).toHaveCount(0);
  // Deshacer desde arriba sin salir del bloque
  await page.keyboard.type(' Otra.');
  await top.locator('[data-act="pg-undo"]').click();
  await expect(top.locator('[data-act="pg-redo"]')).toBeEnabled();
});

test('«Convertir esta lista en»: el tipo cambia con su texto; en una lista salen las sangrías y el botón se queda en icono', async ({ page, seed }) => {
  await open(page, seed);
  await blockWith(page, 'Primera idea').locator('.nb-text').click();
  await bar(page).locator('.kb-type').click();
  const panel = page.locator('#cvPanel');
  await expect(panel).toBeVisible();
  await expect(panel.locator('.cv-h')).toHaveText('Convertir este texto en');
  await expect(panel.locator('.cv-tile')).toHaveText(['Texto', 'Título', 'Subtítulo', 'Lista', 'Numerada', 'Casilla', 'Cita', 'Destacado', 'Código', 'Todos']);
  await expect(panel.locator('[data-convert="p"]')).toBeDisabled();       // el tipo actual, apagado
  await expect(bar(page).locator('.kb-type')).toHaveClass(/is-open/);
  await panel.locator('[data-convert="li"]').click();
  await expect(panel).toBeHidden();
  expect(await typeOf(page, 'Primera idea')).toBe('li');
  await expect(page.locator('[data-block-input]')).toHaveText('Primera idea del tema.');   // sigue escribiendo, con su texto
  await expect(bar(page).locator('.kb-type')).toHaveClass(/is-icon/);
  await expect(bar(page).locator('[data-act="kb-outdent"]')).toBeDisabled();
  // En el punto de debajo, «Añadir sangría» lo mete dentro del de arriba
  await blockWith(page, 'Un punto').locator('.nb-text').click();
  expect(await blockWith(page, 'Un punto').evaluate(el => getComputedStyle(el, '::before').content)).toBe('"•"');   // el punto sigue
  await bar(page).locator('[data-act="kb-indent"]').click();
  await expect(blockWith(page, 'Un punto')).toHaveAttribute('data-ind', '1');
  await expect(bar(page).locator('[data-act="kb-outdent"]')).toBeEnabled();
  await bar(page).locator('.kb-type').click();
  await expect(panel.locator('.cv-h')).toHaveText('Convertir esta lista en');
  await expect(panel.locator('[data-convert="li"]')).toBeDisabled();
  // «⋯ Todos»: buscador con el cursor puesto y los bloques por grupos
  await panel.locator('[data-act="cv-all"]').click();
  await expect(page.locator('#abSearch')).toBeFocused();
  await expect(page.locator('#abList .ab-h')).toHaveText(['Escribir', 'Listas', 'Destacar', 'Insertar', 'Para estudiar']);
  await page.locator('#abSearch').fill('cit');
  await expect(page.locator('#abList .ab-row')).toHaveText(['Cita']);
  await page.locator('#abList [data-convert="quote"]').click();
  await expect(page.locator('#sheet')).toBeHidden();
  expect(await typeOf(page, 'Un punto')).toBe('quote');
});

test('mantener pulsado el tipo: la lista rápida, deslizar hasta «Título» y soltar', async ({ page, seed }) => {
  await open(page, seed);
  await blockWith(page, 'Primera idea').locator('.nb-text').click();
  const box = await bar(page).locator('.kb-type').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.locator('#kbQuick')).toBeVisible();
  await expect(page.locator('#kbQuick [data-quick]')).toHaveText(['Texto', 'Título', 'Subtítulo', 'Lista', 'Numerada', 'Casilla']);
  const it = await page.locator('#kbQuick [data-quick="h1"]').boundingBox();
  await page.mouse.move(it.x + it.width / 2, it.y + it.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('#kbQuick')).toBeHidden();
  await expect(page.locator('#cvPanel')).toHaveCount(0);                 // soltar no abre «Convertir en»
  expect(await typeOf(page, 'Primera idea')).toBe('h1');
});

test('la barra se adapta: en una tabla «＋ Fila» y «＋ Columna»; en el código, «Tab»; «＋ Pregunta» sin seleccionar usa el bloque', async ({ page, seed }) => {
  await open(page, seed);
  await page.locator('#pgBlocks .nb-table td').first().click();
  await expect(bar(page).locator('[data-act="kb-row"]')).toHaveText('＋ Fila');
  await bar(page).locator('[data-act="kb-row"]').click();
  await expect(page.locator('#pgBlocks .nb-table tbody tr')).toHaveCount(2);
  const cols = await page.locator('#pgBlocks .nb-table thead th').count();
  await bar(page).locator('[data-act="kb-col"]').click();
  await expect(page.locator('#pgBlocks .nb-table thead th')).toHaveCount(cols + 1);
  await page.keyboard.press('Escape');
  await page.locator('#pgBlocks .nb-code .nb-text').click();
  await expect(bar(page).locator('[data-act="kb-tab"]')).toHaveText('Tab');
  await bar(page).locator('[data-act="kb-tab"]').click();
  await expect(page.locator('[data-block-input]')).toHaveValue(/ {2}/);
  await page.keyboard.press('Escape');
  await blockWith(page, 'Primera idea').locator('.nb-text').click();
  await bar(page).locator('[data-act="kb-card"]').click();
  await expect(page.locator('#fld-a')).toHaveValue('Primera idea del tema.');
});

test('«->» se convierte en → (no en un trozo de código), y las flechas se dibujan con el icono sin perder el carácter', async ({ page, seed }) => {
  await open(page, seed);
  await blockWith(page, 'Primera idea').locator('.nb-text').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' sube -> baja `a->b`');
  await page.keyboard.press('Escape');
  const text = await page.evaluate(async () => { const { S } = await import('/js/comun.js'); return [...S.pages.values()][0].blocks.find(b => b.text.includes('Primera')).text; });
  expect(text).toBe('Primera idea del tema. sube → baja `a->b`');
  const nb = blockWith(page, 'Primera idea');
  await expect(nb.locator('.ar.ar-r')).toHaveCount(1);
  await expect(nb.locator('.nb-text')).toContainText('sube → baja');      // el carácter sigue en el texto
});
