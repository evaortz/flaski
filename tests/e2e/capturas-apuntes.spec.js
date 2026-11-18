// Capturas del editor de apuntes y sus menús, para revisar el diseño (solo con SHOT=carpeta). No es una prueba.
//   $env:SHOT = '../capturas-editor'; npx playwright test e2e/capturas-apuntes.spec.js
import { test, openApp, openPage } from './fixtures.js';

const NOTES = `# Política monetaria

Resumen del tema 4 para el parcial. Ver también [[Inflación]].

## Por qué suben los tipos

Cuando la inflación sube demasiado, el BCE sube los **tipos de interés**. Pedir dinero prestado sale más caro y eso *enfría* la economía.

> [!NOTE] Ojo
> No confundas el tipo de interés oficial con el Euríbor.

## La cadena

- Tipos de interés ↑ → el crédito sale más caro
- → bajan la inversión y el consumo a crédito
  - sobre todo la compra de vivienda
- → cae la **demanda agregada**

1. El BCE anuncia la subida
2. Los bancos la trasladan
3. Baja la inflación

## Instrumentos

| Instrumento | Qué hace |
| --- | --- |
| Operaciones de mercado abierto | Compra o vende deuda |
| Coeficiente de caja | Reservas obligatorias |

> «La política monetaria actúa con retardos largos y variables.»

\`\`\`
i = r + π
\`\`\`

---

## Para el examen

- [x] Leer el capítulo 4
- [ ] Hacer los ejercicios
- [ ] Repasar el gráfico DA-OA`;

test('capturas de los apuntes @ambos', async ({ page, seed }, info) => {
  test.skip(!process.env.SHOT, 'solo para revisar el diseño');
  test.setTimeout(400000);
  page.setDefaultTimeout(5000);
  const dev = info.project.name === 'movil' ? 'movil' : 'ordenador';
  let n = 0;
  const shot = async (name, full = false) => { n++; await page.waitForTimeout(250); await page.screenshot({ path: `${process.env.SHOT}/${dev}/${String(n).padStart(2, '0')}-${name}.png`, fullPage: full }); };
  const reset = async () => {
    await page.keyboard.press('Escape').catch(() => {});
    await page.evaluate(async () => { const { closeSheet } = await import('/js/pantallas/editor.js'); closeSheet(); document.activeElement?.blur(); window.getSelection()?.removeAllRanges(); }).catch(() => {});
    await page.waitForTimeout(200);
    await page.evaluate(() => window.scrollTo(0, 0));
  };
  const step = async (name, fn, full = false) => {
    try { await fn(); await shot(name, full); } catch (e) { console.log(`✗ ${dev} ${name}: ${e.message.split('\n')[0]}`); }
    await reset();
  };

  const tidy = () => page.evaluate(async () => {
    const { S } = await import('/js/comun.js'); const { redrawBlocks } = await import('/js/pantallas/apuntes.js');
    const p = S.pages.get(S.pageId), i = p.blocks.findIndex(b => b.text.includes('Repasar el gráfico'));
    p.blocks.splice(i + 1); redrawBlocks();
  });
  const blocks = page.locator('#pgBlocks .nb');
  const blockWith = t => page.locator('#pgBlocks .nb', { hasText: t }).first();
  const select = async (t, w) => {
    await blockWith(t).locator('.nb-text').click();
    await page.locator('[data-block-input]').evaluate((el, w) => { const k = el.value.indexOf(w); el.setSelectionRange(k, k + w.length); document.dispatchEvent(new Event('selectionchange')); }, w);
  };

  await seed({ decks: [{ name: 'Tema 4 · Política monetaria' }], pages: [{ md: NOTES, deck: 'Tema 4 · Política monetaria' }, { md: '# Inflación\n\nSubida general de precios.' }] });
  await openApp(page);
  await openPage(page, 'Política monetaria');

  await step('apunte-sin-preguntas', async () => {});
  // Dos preguntas, para que salgan las marcas del margen y el resumen
  for (const [t, w] of [['Cuando la inflación', 'BCE'], ['el crédito sale', 'crédito']]) {
    await select(t, w);
    await page.locator('#selBar [data-act="sel-cloze"]').click();
    await page.locator('.ed-foot button[type="submit"]').click();
    await reset();
  }
  await page.waitForTimeout(4500);   // que se vaya el aviso «Pregunta añadida»
  await step('apunte', async () => {});
  await step('apunte-entero', async () => {}, true);
  await step('apunte-oscuro', async () => { await page.emulateMedia({ colorScheme: 'dark' }); });
  await page.emulateMedia({ colorScheme: 'light' });

  await step('escribiendo', async () => { await blockWith('Cuando la inflación').locator('.nb-text').click(); });
  await step('texto-seleccionado', () => select('Cuando la inflación', 'tipos de interés'));
  if (dev === 'movil') await step('formato-mas', async () => { await select('Cuando la inflación', 'tipos de interés'); await page.locator('#selBar [data-act="fmt-more"]').click(); });
  await step('formato-colores', async () => { await select('Cuando la inflación', 'tipos de interés'); if (dev === 'movil') { await page.locator('#selBar [data-act="fmt-more"]').click(); await page.locator('#fmtMore [data-act="fmt-colors"]').click(); } else await page.locator('#selBar [data-act="fmt-colors"]').click(); });
  await step('crear-pregunta', async () => { await select('Cuando la inflación', 'tipos de interés'); await page.locator('#selBar [data-act="sel-card"]').click(); await page.waitForTimeout(400); });
  await step('preguntas-de-un-bloque', async () => { await blockWith('Cuando la inflación').locator('.nb-cards').click(); });

  await step('menu-barra-slash', async () => {
    await blockWith('Repasar el gráfico').locator('.nb-text').click();
    await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('/');
  });
  await tidy();
  await step('menu-slash-filtrando', async () => {
    await blockWith('Repasar el gráfico').locator('.nb-text').click();
    await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('/tab');
  });
  await tidy();
  await step('menu-enlace-a-apunte', async () => {
    await blockWith('Repasar el gráfico').locator('.nb-text').click();
    await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('[[In');
  });
  await tidy();
  await step('menu-anadir-bloque', async () => { await page.locator('.pg-adds [data-act="block-menu"]').scrollIntoViewIfNeeded(); await page.locator('.pg-adds [data-act="block-menu"]').click(); });
  await step('menu-del-bloque', async () => {
    const b = blockWith('Por qué suben'); await b.locator('.nb-text').click(); await b.locator('.nb-grip').click();
  });
  await step('menu-del-bloque-lista', async () => {
    const b = blockWith('bajan la inversión'); await b.scrollIntoViewIfNeeded(); await b.locator('.nb-text').click(); await b.locator('.nb-grip').click();
  });
  await step('varios-bloques-seleccionados', async () => {
    await page.evaluate(async () => {
      const ids = [...document.querySelectorAll('#pgBlocks .nb')].slice(5, 9).map(e => e.dataset.block);
      const { setBlockSel } = await import('/js/pantallas/apuntes.js'); setBlockSel(ids);
    });
  });
  await step('editando-tabla', async () => { const b = page.locator('#pgBlocks .nb-table').first(); await b.scrollIntoViewIfNeeded(); await b.locator('.nb-text').click(); });
  await step('editando-codigo', async () => { const b = page.locator('#pgBlocks .nb-code').first(); await b.scrollIntoViewIfNeeded(); await b.locator('.nb-text').click(); });
  await step('icono-del-destacado', async () => { const c = page.locator('[data-callout-icon]').first(); await c.scrollIntoViewIfNeeded(); await c.click({ force: true }); });

  await step('buscar', async () => { await page.locator('[data-act="page-menu"]').click(); await page.locator('[data-act="page-find"]').click(); await page.keyboard.type('tipos'); });
  await step('buscar-y-reemplazar', async () => { await page.locator('[data-act="page-menu"]').click(); await page.locator('[data-act="page-find"]').click(); await page.keyboard.type('tipos'); await page.locator('[data-act="find-rep"]').click(); });
  await step('indice', async () => { const b = page.locator('[data-act="toc"]'); if (await b.isVisible()) await b.click(); });
  await step('mas-opciones', async () => { await page.locator('[data-act="page-menu"]').click(); });
  await step('detalles', async () => { await page.locator('[data-act="page-menu"]').click(); await page.locator('[data-act="page-details"]').click(); });
  await step('formato-y-atajos', async () => { await page.locator('[data-act="page-menu"]').click(); await page.locator('#sheet [data-act="notes-help"]').click(); });
  await step('sugerir-preguntas', async () => { await page.locator('[data-act="page-menu"]').click(); await page.locator('#sheet [data-act="suggest-cards"]').click(); await page.waitForTimeout(600); });
  await step('icono-del-apunte', async () => { await page.locator('[data-act="page-menu"]').click(); await page.locator('[data-act="page-details"]').click(); await page.locator('#sheet [data-act="page-icon"]').click(); });
  await step('etiquetas', async () => { await page.locator('[data-act="page-menu"]').click(); await page.locator('[data-act="page-details"]').click(); await page.locator('#sheet [data-act="page-tags"]').click(); });
  await step('modo-leer', async () => { await page.locator('[data-act="pg-mode"][data-mode="read"]').click(); });
  await step('al-bajar', async () => { await blockWith('Los bancos').scrollIntoViewIfNeeded(); await page.evaluate(() => scrollBy(0, 120)); });
  await page.locator('.pg-pencil').click();
  await step('apartado-plegado', async () => { const b = blockWith('La cadena'); await b.hover(); await b.locator('.nb-fold').click({ force: true }); });
  await step('modo-repasar', async () => { await page.locator('[data-act="pg-mode"][data-mode="review"]').click(); await page.waitForTimeout(400); });
  await step('apunte-nuevo-vacio', async () => {
    await page.evaluate(async () => { const { newPage } = await import('/js/pantallas/apuntes.js'); newPage(); });
    await page.waitForTimeout(400);
  });
});
