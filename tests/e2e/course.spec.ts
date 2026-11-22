import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp } from './helpers';

const CONTENT = join(process.cwd(), 'tests/fixtures/content');

async function openEx00(page: Page) {
  await page.getByRole('button', { name: /Démo 00/ }).click();
  await page.getByRole('button', { name: /Le fichier z/ }).click();
  await expect(page.getByRole('heading', { name: 'Le fichier z' })).toBeVisible();
}

test('a mission, from Vérifier to the Moulinette', async () => {
  const { app, page, userData } = await launchApp({ FORTY_CONTENT: CONTENT });
  const demo = page.getByRole('region', { name: 'Démo' });
  await expect(demo).toContainText('Ouvert');
  await expect(page.getByRole('region', { name: 'Suite' })).toContainText('🔒');

  await openEx00(page);
  await expect(page.getByTestId('editor')).toBeVisible();
  await expect(page.getByTestId('terminal')).toBeVisible();

  await page.evaluate(() => (window as unknown as { forty: { fs: { writeText(p: string, t: string): Promise<void> } } }).forty.fs.writeText('demo/demo00/ex00/z', 'Z\n'));
  await page.getByRole('button', { name: '✓ Vérifier' }).click();
  await expect(page.getByText('Bravo ! Mission réussie.')).toBeVisible({ timeout: 10_000 });

  await page.getByRole('button', { name: 'Démo 00' }).click();
  await page.getByRole('button', { name: 'Rendre' }).click();
  await expect(page.getByText("C'est rendu ✓")).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Lancer la Moulinette' }).click();
  await expect(page.getByText('50/100', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Module validé 🎉')).toBeVisible();
  await expect(page.getByText('Tu pourras relancer la Moulinette dans 15 min.')).toBeVisible();
  expect(existsSync(join(userData, 'vogsphere/demo/demo00.git/HEAD'))).toBe(true);
  await app.close();
});

test('Vérifier checks what was just typed, without waiting for the autosave', async () => {
  const { app, page } = await launchApp({ FORTY_CONTENT: CONTENT });
  await openEx00(page);
  const editor = page.getByTestId('editor');
  await editor.locator('.view-lines').click();
  await page.keyboard.type('Z');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '✓ Vérifier' }).click();
  await expect(page.getByText('Bravo ! Mission réussie.')).toBeVisible({ timeout: 10_000 });
  await app.close();
});

test('the terminal of a mission starts in its folder', async () => {
  const { app, page } = await launchApp({ FORTY_CONTENT: CONTENT });
  await openEx00(page);
  await page.getByTestId('terminal').click();
  await page.keyboard.type('pwd');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.getByTestId('terminal').locator('.xterm-rows').innerText(), { timeout: 10_000 })
    .toContain('demo/demo00/ex00');
  await app.close();
});
