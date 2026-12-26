import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import medicion from '../src/medicion.json' with { type: 'json' };

const pasos = Object.values(medicion.pasos);
const RITMOS = medicion.pasos.original.ritmos.map((p) => p.ritmo);

async function abrir(page: Page) {
  const fallas: string[] = [];
  page.on('pageerror', (e) => fallas.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') fallas.push(m.text()); });
  await page.addInitScript(() => localStorage.setItem('marea:descargo:v1', 'si'));
  await page.goto('./');
  await expect(page.locator('.tanque')).toHaveCount(4);
  return fallas;
}
const esperando = (page: Page, i: number) => page.locator('.dentro b').nth(i).textContent().then((t) => Number(t!.replace(/\D/g, '')));

test('pide aceptar el descargo antes de usarse', async ({ page }) => {
  await page.goto('./');
  const aviso = page.getByRole('dialog');
  await expect(aviso).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(aviso).toBeVisible();
  await expect(aviso.getByRole('button')).toBeDisabled();
  await aviso.getByRole('checkbox').check();
  await aviso.getByRole('button', { name: 'Aceptar y continuar' }).click();
  await expect(aviso).toBeHidden();
  await page.reload();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('mover el control cambia los tanques y el renglón de la tabla', async ({ page }) => {
  const fallas = await abrir(page);
  const control = page.getByRole('slider');
  await control.focus();
  await page.keyboard.press('Home');
  await expect(page.locator('#cuantas')).toHaveText(String(RITMOS[0]));
  await expect(page.locator('tr.elegida button')).toHaveText(String(RITMOS[0]));
  await page.keyboard.press('ArrowRight');
  await expect(control).toHaveAttribute('aria-valuetext', `${RITMOS[1]} personas por segundo`);
  await page.getByRole('button', { name: `Ver ${RITMOS.at(-1)} personas por segundo` }).click();
  await expect(control).toHaveValue(String(RITMOS.length - 1));
  // Lo que dice cada tanque es lo que dice su columna de la tabla.
  const celdas = await page.locator('tr.elegida td').allTextContents();
  expect(await page.locator('p.bien strong').allTextContents()).toEqual(celdas);
  expect(fallas).toEqual([]);
});

test('con mucha gente la versión original se llena y la última no', async ({ page }) => {
  await abrir(page);
  // Los tanques tardan unos segundos en llegar a su nivel.
  await expect.poll(async () => (await esperando(page, 0)) / Math.max(1, await esperando(page, 3)), { timeout: 15_000 }).toBeGreaterThan(2);
});

test('pausar detiene la gente', async ({ page }) => {
  await abrir(page);
  await expect.poll(() => esperando(page, 0)).toBeGreaterThan(5);
  await page.getByRole('button', { name: 'Pausar' }).click();
  const antes = await page.locator('.dentro b').allTextContents();
  await page.waitForTimeout(500);
  expect(await page.locator('.dentro b').allTextContents()).toEqual(antes);
  await expect(page.getByRole('button', { name: 'Mover' })).toBeVisible();
});

test('sin movimiento muestra el nivel ya lleno y quieto', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await abrir(page);
  await expect(page.getByRole('button', { name: 'Mover' })).toBeVisible();
  const antes = await esperando(page, 0);
  expect(antes).toBeGreaterThan(20);
  await page.waitForTimeout(400);
  expect(await esperando(page, 0)).toBe(antes);
});

test('los textos salen de la medición', async ({ page }) => {
  await abrir(page);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`De ${medicion.pasos.original.aguanta} a ${medicion.pasos.procesos.aguanta}`);
  await expect(page.locator('#nunca')).toContainText(medicion.citas.toLocaleString('es-MX'));
  for (const id of ['roto', 'arreglo', 'sospecha', 'metodo']) await expect(page.locator(`#${id}`)).not.toContainText(/undefined|NaN|null/);
  await expect(page.locator('tbody td')).toHaveCount(RITMOS.length * pasos.length);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`sin fallas de accesibilidad ni desborde (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await abrir(page);
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
    await page.locator('#ver-descargo').click();
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([]);
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}`).toBeLessThanOrEqual(0);
      const salidas = await page.evaluate(() => [...document.querySelectorAll('td, th, .bien strong, .dentro')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
      expect(salidas, `${width}`).toEqual([]);
    }
  });
}
