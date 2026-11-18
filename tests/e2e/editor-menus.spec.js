// Editor de apuntes · paso 11: el menú «/» (los que más usas, los grupos, el atajo de Markdown, filtrar con las letras
// en negrita) y el menú «[[» (icono y carpeta, crear el apunte, enlazar un apartado con «#»)
import { test, expect, openApp, openPage } from './fixtures.js';

const ed = page => page.locator('[data-block-input]');
async function newLine(page) {
  await page.locator('#pgBlocks .nb').last().locator('.nb-text').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
}

test('menú «/»: «Los que más usas», los grupos con su color y su atajo; filtra con las letras en negrita; Intro elige', async ({ page, seed }) => {
  await seed({ pages: [{ md: '# Tema\n\nTexto.' }] });
  await openApp(page);
  await openPage(page, 'Tema');
  await newLine(page);
  await page.keyboard.type('/');
  const menu = page.locator('#blockMenu');
  await expect(menu).toBeVisible();
  await expect(menu.locator('.sl-h')).toHaveText(['Los que más usas', 'Escribir', 'Listas', 'Destacar', 'Insertar']);
  await expect(menu.locator('[data-block-type="h1"] kbd')).toHaveText('#');
  await expect(menu.locator('[data-block-type="ol"] kbd').last()).toHaveText('1.');
  await expect(menu.locator('[data-block-type="h1"] .bk-ic')).toHaveClass(/bk-write/);
  await page.keyboard.type('ta');
  await expect(menu.locator('.sl-row')).toHaveCount(1);
  await expect(menu.locator('.sl-n b')).toHaveText('Ta');                    // «Tabla», con «Ta» en negrita
  await page.keyboard.press('Enter');
  await expect(page.locator('#pgBlocks .nb-table')).toHaveCount(1);
  // Lo elegido pasa a «Los que más usas»
  await page.keyboard.press('Escape');
  await page.locator('#pgBlocks .nb-p').first().locator('.nb-text').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  await expect(menu.locator('.sl-h').first()).toHaveText('Los que más usas');
  await expect(menu.locator('.sl-row').first()).toHaveAttribute('data-block-type', 'table');
  // Espacio cierra el menú
  await page.keyboard.type(' ');
  await expect(menu).toBeHidden();
});

test('menú «[[»: los apuntes con su carpeta, «＋ Crear el apunte», la pista del «#» y enlazar un apartado', async ({ page, seed }) => {
  await seed({ folders: ['Economía'], pages: [{ md: '# Inflación\n\n## Causas\n\nTexto.\n\n## Efectos\n\nMás texto.', folder: 'Economía' }, { md: '# Tema\n\nTexto.' }] });
  await openApp(page);
  await openPage(page, 'Tema');
  await newLine(page);
  await page.keyboard.type('Ver [[Infl');
  const menu = page.locator('#wikiMenu');
  await expect(menu.locator('.sl-h')).toHaveText('Enlazar a un apunte');
  await expect(menu.locator('.sl-row').first()).toContainText('Inflación');
  await expect(menu.locator('.sl-row').first().locator('small')).toHaveText('Economía');
  await expect(menu.locator('.sl-row').last()).toContainText('＋ Crear el apunte «Infl»');
  await expect(menu.locator('.sl-hint')).toContainText('Escribe # después del nombre para enlazar un apartado');
  // Un apartado: «Inflación#Efectos»
  await page.keyboard.type('ación#Ef');
  await expect(menu.locator('.sl-row')).toHaveCount(1);
  await expect(menu.locator('.sl-row')).toContainText('Efectos');
  await page.keyboard.press('Enter');
  await expect(ed(page)).toHaveJSProperty('value', 'Ver [[Inflación#Efectos]]');
  await page.keyboard.press('Escape');
  // Al abrir el enlace, el apunte en ese apartado
  await page.locator('#pgBlocks a.wl').click();
  await expect(page.locator('#pgTitle')).toHaveValue('Inflación');
  await expect(page.locator('#pgBlocks .nb.flash')).toContainText('Efectos');
});
