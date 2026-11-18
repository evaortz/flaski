// Editor de apuntes · paso 1: la cabecera corta (volver, «…» y «Estudiar · N»), Leer · Escribir · Repasar, el «…» en
// tres grupos y, al bajar, el apartado en el que estás
import { test, expect, openApp, openPage, nav, pageMenu } from './fixtures.js';

const NOTES = `# Política monetaria

Resumen del tema 4 para el parcial.

## Por qué suben los tipos

Cuando la inflación sube demasiado, el BCE sube los **tipos de interés**.

## La cadena

${Array.from({ length: 14 }, (_, i) => `- Paso ${i + 1} de la cadena: el crédito sale más caro y baja el consumo.`).join('\n')}

## Instrumentos

Operaciones de mercado abierto y coeficiente de caja.

${Array.from({ length: 14 }, (_, i) => `Instrumento ${i + 1}: cómo lo usa el banco central.`).join('\n\n')}`;

const blockWith = (page, t) => page.locator('#pgBlocks .nb', { hasText: t }).first();
// Una pregunta «Hueco» con una palabra del bloque
async function cloze(page, t, w) {
  await blockWith(page, t).locator('.nb-text').click();
  await page.locator('[data-block-input]').evaluate((el, w) => { const k = el.value.indexOf(w); el.setSelectionRange(k, k + w.length); document.dispatchEvent(new Event('selectionchange')); }, w);
  await page.locator('#selBar [data-act="sel-cloze"]').click();
  await expect(page.locator('#toast')).toContainText('Hueco creado');
  await page.keyboard.press('Escape');
}

test('la cabecera: volver, «…» y «Estudiar · N» como única acción principal; el texto empieza arriba', async ({ page, seed }) => {
  await seed({ decks: [{ name: 'Tema 4' }], pages: [{ md: NOTES, deck: 'Tema 4' }] });
  await openApp(page);
  await openPage(page, 'Política monetaria');
  const top = page.locator('.pg-top');
  await expect(top.locator('.pg-back')).toBeVisible();
  await expect(top.locator('[data-act="page-menu"]')).toBeVisible();
  await expect(top.locator('.pg-study')).toHaveCount(0);                      // sin preguntas, nada que estudiar
  // Fuera de la cabecera: lista, carpeta, etiquetas, «Añadir icono», «Apunte | Mapa», el resumen y «Sugerir preguntas»
  await expect(page.locator('#main :is(.pg-props, #pgDeck, .pg-addicon, .mp-seg, .pg-status, [data-act="suggest-cards"])')).toHaveCount(0);
  await expect(page.locator('.pg-mode .seg-b')).toHaveText(['Leer', 'Escribir', 'Repasar']);
  await expect(page.locator('.pg-mode [aria-pressed="true"]')).toHaveText('Escribir');
  // El primer bloque, justo debajo del título y el selector
  const first = await page.locator('#pgBlocks .nb').first().boundingBox();
  expect(first.y).toBeLessThan(320);   // (antes, a unos 700 px; ahora con el título, el selector y el aviso de preguntas posibles)

  await cloze(page, 'Cuando la inflación', 'BCE');
  await cloze(page, 'Paso 1 de', 'crédito');
  await expect(top.locator('.pg-study')).toHaveText('Estudiar · 2');
  await expect(page.locator('#main .primary')).toHaveCount(1);                // un solo botón principal
  await top.locator('.pg-study').click();
  await expect(page.locator('.studybar .left')).toContainText('pregunta 1 de 2');
});

test('el «…»: Este apunte, Preguntas y Más; Detalles guarda la lista y la carpeta al momento', async ({ page, seed }) => {
  await seed({ decks: [{ name: 'Tema 4' }, { name: 'Otra' }], folders: ['Economía'], pages: [{ md: NOTES, deck: 'Tema 4' }] });
  await openApp(page);
  await openPage(page, 'Política monetaria');
  await pageMenu(page);
  await expect(page.locator('#sheetBody .pm-h')).toHaveText(['Este apunte', 'Preguntas', 'Más']);
  await expect(page.locator('#sheetBody .pm-row .pm-l')).toHaveText(['Detalles', 'Índice', 'Buscar y reemplazar', 'En tu plan',
    'Sugerir preguntas', 'Preguntas con IA', 'Importar', 'Exportar o copiar como texto', 'Formato y atajos', 'Borrar apunte']);
  await expect(page.locator('#sheetBody .pm-row.danger')).toHaveText(/Borrar apunte/);
  await page.locator('#sheetBody [data-act="page-details"]').click();
  await page.locator('#pgDeck').selectOption({ label: 'Otra' });
  await page.locator('#pgFolder').selectOption({ label: 'Economía' });
  await page.locator('#sheetBody [data-act="close-sheet"]').click();
  const p = await page.evaluate(async () => { const { S } = await import('/js/comun.js'); const p = [...S.pages.values()][0]; return { deck: S.decks.get(p.deck_id)?.name, folder: S.folders.get(p.folder_id)?.name }; });
  expect(p).toEqual({ deck: 'Otra', folder: 'Economía' });
  await expect(page.locator('.pg-back')).toHaveAttribute('data-nfolder', /.+/);   // «volver» lleva a su carpeta
  // «Exportar o copiar como texto»: copiar está en la misma hoja
  await pageMenu(page, 'export-page');
  await expect(page.locator('#sheetBody [data-act="page-copy-md"]')).toBeVisible();
  // Buscar e índice, desde el «…»
  await page.keyboard.press('Escape');
  await pageMenu(page, 'page-find');
  await expect(page.locator('#findQ, .find-bar input').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await pageMenu(page, 'page-toc');
  await expect(page.locator('#sheetBody .toc-row')).toHaveText(['Por qué suben los tipos', 'La cadena', 'Instrumentos']);
});

test('modo Leer: solo el texto, tocarlo no abre el teclado, el lápiz pasa a Escribir y el apunte lo recuerda', async ({ page, seed }) => {
  await seed({ decks: [{ name: 'Tema 4' }], pages: [{ md: NOTES, deck: 'Tema 4' }] });
  await openApp(page);
  await openPage(page, 'Política monetaria');
  await cloze(page, 'Cuando la inflación', 'BCE');
  await expect(page.locator('#pgBlocks .nb-cards:not([data-sec])')).toHaveCount(1);
  await page.locator('.pg-mode [data-mode="read"]').click();
  await expect(page.locator('.pg-mode [aria-pressed="true"]')).toHaveText('Leer');
  for (const pill of await page.locator('#pgBlocks .nb-cards').all()) await expect(pill).toBeHidden();   // sin pastillas de preguntas
  await expect(page.locator('.pg-adds')).toBeHidden();
  await blockWith(page, 'Cuando la inflación').locator('.nb-text').click();
  await expect(page.locator('[data-block-input]')).toHaveCount(0);           // no se edita
  await expect(page.locator('#pgTitle')).toHaveAttribute('readonly', '');
  await expect(page.locator('.pg-top .pg-study')).toHaveText('Estudiar · 1');  // estudiar manda; el lápiz es secundario
  await expect(page.locator('.pg-pencil')).toBeVisible();
  await expect(page.locator('.pg-pencil')).not.toHaveClass(/primary/);

  // Al volver al apunte sigue en Leer; un apunte nuevo empieza en Escribir
  await nav(page, 'Biblioteca');
  await openPage(page, 'Política monetaria');
  await expect(page.locator('.pg-mode [aria-pressed="true"]')).toHaveText('Leer');
  await nav(page, 'Biblioteca');
  await page.locator('[data-act="new-page"]').first().click();
  await expect(page.locator('.pg-mode [aria-pressed="true"]')).toHaveText('Escribir');
  await openPage(page, 'Política monetaria');
  await page.locator('.pg-pencil').click();
  await expect(page.locator('.pg-mode [aria-pressed="true"]')).toHaveText('Escribir');
  await blockWith(page, 'Cuando la inflación').locator('.nb-text').click();
  await expect(page.locator('[data-block-input]')).toHaveCount(1);
});

test('al bajar, la barra dice en qué apartado estás y al tocarla se abre el índice', async ({ page, seed }) => {
  await seed({ pages: [{ md: NOTES }] });
  await openApp(page);
  await openPage(page, 'Política monetaria');
  const where = page.locator('.pg-top .pg-where');
  await expect(where).toBeHidden();
  await blockWith(page, 'Paso 9 de').scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 200);
  await expect(where).toBeVisible();
  await expect(where.locator('small')).toHaveText('Política monetaria');
  await expect(where.locator('b')).toHaveText('La cadena');
  await expect(page.locator('.pg-mode')).not.toBeInViewport();               // el selector se va al bajar
  await where.click();
  await expect(page.locator('#sheetBody .toc-row')).toHaveCount(3);
  await expect(page.locator('#sheetBody .toc-row.is-cur')).toHaveText('La cadena');   // el actual, marcado
  await expect(page.locator('#sheetBody .toc-now')).toHaveText('Estás en «La cadena»');
  await page.locator('#sheetBody [data-toc]', { hasText: 'Instrumentos' }).click();
  await expect(where.locator('b')).toHaveText('Instrumentos');
});
