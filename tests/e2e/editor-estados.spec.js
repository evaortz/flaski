// Editor de apuntes · pasos 7 y 8: Detalles (etiquetas con ✕), el icono en dos toques, buscar y reemplazar en el sitio
// de la barra de arriba, varios bloques con «Seleccionar», el apunte nuevo vacío y Repasar con una tarjeta pequeña
import { test, expect, openApp, openPage, nav, pageMenu } from './fixtures.js';

const NOTES = '# Célula\n\nLa **membrana** protege la célula.\n\nEl **núcleo** guarda el ADN.\n\nLa célula es la unidad de la vida.';

test('Detalles: las etiquetas como pastillas con ✕ y el icono en dos toques (buscar, «Para estudiar», quitar)', async ({ page, seed }) => {
  await seed({ pages: [{ md: NOTES }] });
  await openApp(page);
  await openPage(page, 'Célula');
  await pageMenu(page, 'page-details');
  await expect(page.locator('#sheetBody .prop-k')).toContainText(['Las preguntas van a', 'Carpeta', 'Etiquetas']);
  await expect(page.locator('#sheetBody [data-act="save-page-icon"], #sheetBody button.primary')).toHaveCount(0);   // sin «Guardar»
  // Una etiqueta y quitarla con su ✕
  await page.locator('#sheetBody [data-act="page-tags"]').click();
  await page.locator('#f-newtag').fill('examen');
  await page.locator('[data-act="add-tag-inline"]').click();
  await page.locator('[data-act="save-page-tags"]').click();
  await expect(page.locator('#sheetBody .dt-tag')).toHaveText('examen');
  await page.locator('#sheetBody [data-act="page-untag"]').click();
  await expect(page.locator('#sheetBody .dt-tag')).toHaveCount(0);
  // El icono: buscar y tocar uno
  await page.locator('#sheetBody [data-act="page-icon"]').click();
  await expect(page.locator('#sheetBody .pi-h').first()).toHaveText('Para estudiar');
  await expect(page.locator('#sheetBody .pi-grid').first().locator('.pi-e')).toHaveCount(16);
  await page.locator('#piSearch').fill('microscopio');
  await expect(page.locator('#piList [data-page-emoji="🔬"]')).toBeVisible();
  await page.locator('#piList [data-page-emoji="🔬"]').click();
  await expect(page.locator('#sheetBody h2')).toHaveText('Detalles');
  await page.locator('#sheetBody [data-act="close-sheet"]').click();
  await expect(page.locator('.pg-titlerow .pg-icon')).toHaveText('🔬');
  // Quitar el icono: ya no se ve nada junto al título
  await pageMenu(page, 'page-details');
  await page.locator('#sheetBody [data-act="page-icon"]').click();
  await page.locator('#sheetBody [data-act="page-icon-clear"]').click();
  await page.locator('#sheetBody [data-act="close-sheet"]').click();
  await expect(page.locator('.pg-titlerow .pg-icon')).toHaveCount(0);
});

test('buscar y reemplazar en el sitio de la barra de arriba: «2 de 2», anterior, siguiente, «Cambiar» y «Todos» @ambos', async ({ page, seed }) => {
  await seed({ pages: [{ md: NOTES }] });
  await openApp(page);
  await openPage(page, 'Célula');
  await pageMenu(page, 'page-find');
  await expect(page.locator('.pg-top')).toBeHidden();
  const bar = page.locator('#findBar');
  await expect(bar.locator('.find-row')).toHaveCount(2);
  await page.locator('#findQ').fill('célula');
  await expect(page.locator('#findCount')).toHaveText('1 de 2');
  await bar.locator('[data-act="find-next"]').click();
  await expect(page.locator('#findCount')).toHaveText('2 de 2');
  await expect(page.locator('#findR')).toHaveAttribute('placeholder', 'Cambiar por…');
  await expect(bar.locator('[data-act="find-one"]')).toHaveText('Cambiar');
  await expect(bar.locator('[data-act="find-all"]')).toHaveText('Todos');
  // Nada se sale de la barra (antes el botón se cortaba)
  const box = await bar.boundingBox(), vw = page.viewportSize().width;
  for (const b of await bar.locator('button').all()) { const r = await b.boundingBox(); expect(r.x + r.width).toBeLessThanOrEqual(Math.min(vw, box.x + box.width) + 1); }
  await bar.locator('.find-x').click();
  await expect(page.locator('#findBar')).toHaveCount(0);
  await expect(page.locator('.pg-top')).toBeVisible();
});

test('varios bloques: el asa › «Seleccionar», casillas, «2 bloques», «Convertir», duplicar y borrar', async ({ page, seed }) => {
  await seed({ pages: [{ md: NOTES }] });
  await openApp(page);
  await openPage(page, 'Célula');
  const nb = i => page.locator('#pgBlocks .nb').nth(i);
  await nb(0).locator('.nb-text').click();
  await nb(0).locator('.nb-grip').click();
  await page.locator('#blkOps [data-bop="select"]').click();
  await expect(nb(0).locator('.nb-pick')).toBeVisible();
  await expect(nb(1).locator('.nb-pick')).toBeVisible();
  await nb(1).click();
  const bar = page.locator('#blkBar');
  await expect(bar.locator('.blk-count')).toHaveText('2 bloques');
  await expect(bar.locator('.bs-conv')).toHaveText('Convertir');
  await expect(page.locator('[data-block-input]')).toHaveCount(0);           // marcar no abre el teclado
  await bar.locator('[data-act="bsel-del"]').click();
  await expect(page.locator('#pgBlocks .nb')).toHaveCount(1);
  await expect(bar).toBeHidden();
});

test('el apunte nuevo vacío: «Título del apunte», «Escribe aquí» y los atajos para empezar', async ({ page }) => {
  await openApp(page);
  await nav(page, 'Biblioteca');
  await page.locator('[data-act="new-page"]').first().click();
  await expect(page.locator('#pgTitle')).toHaveAttribute('placeholder', 'Título del apunte');
  await expect(page.locator('#pgBlocks .nb-text').first()).toHaveAttribute('data-ph', 'Escribe aquí');
  await expect(page.locator('#pgStart .pg-chip')).toHaveText(['Título', 'Lista', 'Importar', 'Pegar texto']);
  await expect(page.locator('#pgStart')).toContainText('O escribe / para elegir cualquier bloque');
  await expect(page.locator('.pg-adds .pg-slash')).toBeHidden();             // (el «/», ya en la frase de arriba)
  await page.locator('#pgStart [data-type="li"]').click();
  await expect(page.locator('#pgBlocks .nb').first()).toHaveClass(/nb-li/);
  await expect(page.locator('#pgStart')).toHaveCount(0);
});

test('Repasar: lo tapado en lavanda y abajo una tarjeta pequeña con «1 de N» y «Destapar»', async ({ page, seed }) => {
  await seed({ pages: [{ md: NOTES }] });
  await openApp(page);
  await openPage(page, 'Célula');
  await page.locator('.pg-mode [data-mode="review"]').click();
  const gap = page.locator('.rv-gap').first();
  expect(await gap.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(217, 220, 245)');
  const mini = page.locator('.rv-mini');
  await expect(mini).toContainText('Toca un hueco para destaparlo');
  await expect(mini.locator('.rv-mini-n')).toHaveText('1 de 2');
  const h = await page.locator('#rvFoot').evaluate(el => el.getBoundingClientRect().height);
  expect(h).toBeLessThan(90);                                               // ya no tapa media pantalla
  await mini.locator('[data-act="rv-reveal"]').click();
  await expect(page.locator('#rvFoot .rv-grades')).toBeVisible();
});
