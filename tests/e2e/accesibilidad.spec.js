// Auditoría de accesibilidad de diciembre: el calendario con un solo foco, las hojas como diálogo de verdad
// y el rojo del código y de los errores con 4,5:1
import { test, expect, openApp, nav, openDeck, openPage, startTanda } from './fixtures.js';

const qs = n => Array.from({ length: n }, (_, i) => [`p${i}`, `r${i}`]);

// El calendario de «Hoy» eran ~180 paradas del tabulador sin nombre: ahora una sola, y las flechas cambian de día
test('calendario de actividad: una sola parada del tabulador, flechas para cambiar de día y cada día con nombre @ambos', async ({ page, seed }) => {
  await seed({ decks: [{ name: 'Macro', cards: qs(4), studied: { due: 2, interval: 3 } }] });
  await openApp(page);
  await nav(page, 'Hoy');
  const cells = page.locator('#hmHost rect.hm');
  await expect(cells.first()).toBeAttached();
  expect(await page.locator('#hmHost rect.hm[tabindex="0"]').count()).toBe(1);
  const today = page.locator('#hmHost rect.hm-today');
  await expect(today).toHaveAttribute('tabindex', '0');
  await expect(today).toHaveAttribute('aria-label', /: \d+ repasos?/);
  await today.focus();
  await page.keyboard.press('ArrowLeft');                       // la semana anterior, mismo día
  const k = +(await today.getAttribute('data-k'));
  const prev = page.locator(`#hmHost rect.hm[data-k="${k - 7}"]`);
  await expect(prev).toBeFocused();
  await expect(prev).toHaveAttribute('tabindex', '0');
  await expect(today).toHaveAttribute('tabindex', '-1');
  await page.keyboard.press('ArrowUp');                         // el día anterior
  await expect(page.locator(`#hmHost rect.hm[data-k="${k - 8}"]`)).toBeFocused();
  // los días fuera del periodo no se leen
  const out = page.locator('#hmHost rect.hm.is-out').first();
  if (await out.count()) await expect(out).toHaveAttribute('aria-hidden', 'true');
});

// Las hojas se anunciaban como diálogo sin nombre, el tabulador salía a la pantalla de detrás y al cerrar el foco se perdía
test('hoja: con nombre, el tabulador no sale de ella y al cerrar el foco vuelve a lo que la abrió @ambos', async ({ page, seed }) => {
  await seed({ decks: [{ name: 'Macro', cards: qs(2) }] });
  await openApp(page);
  await openDeck(page, 'Macro');
  const opener = page.locator('#main [data-act="deck-menu"]:visible');
  await opener.focus();
  await page.keyboard.press('Enter');
  const body = page.locator('#sheetBody');
  // En el ordenador el menú de la lista es un desplegable: la hoja, la de una pregunta nueva («＋» → Pregunta)
  const desk = await page.locator('#dkPop:not([hidden])').count() > 0;
  if (desk) {
    await page.keyboard.press('Escape');
    await page.locator('#main [data-act="add-menu"]').click();
    await page.locator('#dkPop:not([hidden]) [data-act="new-card"]').click();
  }
  await expect(page.locator('#sheet')).toBeVisible();
  await expect(body).toHaveAttribute('aria-modal', 'true');
  const name = await body.evaluate(b => b.getAttribute('aria-label') || document.getElementById(b.getAttribute('aria-labelledby'))?.textContent.trim());
  expect(name).toBeTruthy();
  expect(await body.evaluate(b => b.contains(document.activeElement))).toBe(true);
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press(i % 5 === 4 ? 'Shift+Tab' : 'Tab');
    expect(await body.evaluate(b => b.contains(document.activeElement))).toBe(true);
  }
  if (desk) expect(name).toBe('Nueva pregunta');
  await page.keyboard.press('Escape');
  await expect(page.locator('#sheet')).toBeHidden();
  if (!desk) await expect(opener).toBeFocused();
  // lo de detrás vuelve a responder
  expect(await page.locator('body > .app').evaluate(el => el.inert)).toBe(false);
});

// Contraste con el fondo de verdad (el primero opaco hacia arriba)
const ratio = el => {
  const rgba = c => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = '#000'; x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data]; };
  const over = (f, b) => { const a = f[3] / 255; return [0, 1, 2].map(i => f[i] * a + b[i] * (1 - a)); };
  // el fondo: se mezclan las capas semitransparentes desde el body hacia arriba
  const chain = []; for (let p = el; p && p !== document.documentElement; p = p.parentElement) chain.unshift(rgba(getComputedStyle(p).backgroundColor));
  let bg = rgba(getComputedStyle(document.documentElement).backgroundColor).slice(0, 3);
  if (rgba(getComputedStyle(document.documentElement).backgroundColor)[3] === 0) bg = [255, 255, 255];
  for (const c of chain) if (c[3]) bg = over(c, bg);
  const fg = over(rgba(getComputedStyle(el).color), bg);
  const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [l1, l2] = [lum(fg), lum(bg)].sort((x, y) => y - x);
  return Math.round(((l1 + 0.05) / (l2 + 0.05)) * 100) / 100;
};

test('el código de un apunte y los mensajes de error con 4,5:1, en claro y en oscuro', async ({ page, seed }) => {
  await seed({ pages: [{ md: '# Funciones\n\nUsa `print()` para escribir.' }] });
  await openApp(page);
  await openPage(page, 'Funciones');
  const code = page.locator('#pgBlocks code').first();
  await expect(code).toBeVisible();
  const bad = [];
  for (const theme of ['light', 'dark']) {
    await page.evaluate(async t => { const { S } = await import('/js/comun.js'); const { applyLook } = await import('/js/prefs.js'); S.prefs.look.theme = t; applyLook(S.prefs.look); }, theme);
    const c = await code.evaluate(ratio);
    if (c < 4.5) bad.push(`código (${theme}): ${c}`);
    const e = await page.evaluate(ratio => { const p = document.createElement('p'); p.className = 'error'; p.textContent = 'No se ha podido guardar'; document.querySelector('#main').append(p); const r = new Function('return ' + ratio)()(p); p.remove(); return r; }, ratio.toString());
    if (e < 4.5) bad.push(`error (${theme}): ${e}`);
  }
  expect(bad).toEqual([]);
});

// El apunte y la tanda no tenían título principal (el del apunte es un campo): ahora un h1 para lectores de pantalla
test('el apunte y la tanda tienen un título principal para los lectores de pantalla', async ({ page, seed }) => {
  await seed({ decks: [{ name: 'Macro', cards: qs(2) }], pages: [{ md: '# Funciones\n\nTexto.' }] });
  await openApp(page);
  await openPage(page, 'Funciones');
  await expect(page.getByRole('heading', { level: 1, name: 'Funciones' })).toBeAttached();
  await page.locator('#pgTitle').fill('Funciones y gráficas');
  await expect(page.getByRole('heading', { level: 1, name: 'Funciones y gráficas' })).toBeAttached();
  await nav(page, 'Hoy');
  await startTanda(page);
  await expect(page.getByRole('heading', { level: 1, name: /^Estudiar/ })).toBeAttached();
});

// En el móvil, el icono de un destacado (26 px) y el lápiz del nombre (36 px) responden en 44 × 44 px sin cambiar de tamaño
test('móvil: el icono de un destacado y el lápiz del nombre se tocan en 44 × 44 px', async ({ page, seed }, info) => {
  test.skip(info.project.name !== 'movil', 'zonas táctiles');
  await seed({ pages: [{ md: '# Notas\n\n> [!NOTE] Ojo\n> Importante.' }] });
  await openApp(page);
  const hit = loc => loc.evaluate(el => {
    const r = el.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const at = (x, y) => el.contains(document.elementFromPoint(x, y));
    return at(cx - 21, cy) && at(cx + 21, cy) && at(cx, cy - 21) && at(cx, cy + 21);
  });
  await openPage(page, 'Notas');
  const ico = page.locator('#pgBlocks .nb-icon').first();
  await expect(ico).toBeVisible();
  expect(await ico.evaluate(el => el.getBoundingClientRect().width)).toBeLessThan(30);   // el dibujo sigue igual
  expect(await hit(ico)).toBe(true);
  await nav(page, 'Perfil');
  const pen = page.locator('.pr-edit');
  await expect(pen).toBeVisible();
  expect(await hit(pen)).toBe(true);
});
