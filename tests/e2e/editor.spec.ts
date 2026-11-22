import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, openScratch } from './helpers';

test('shows the main screen panels', async () => {
  const { app, page } = await launchApp();
  await openScratch(page);
  await expect(page.getByText("Ta mission s'affichera ici.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Réglages' })).toBeVisible();
  await expect(page.getByTestId('terminal')).toBeVisible();
  await app.close();
});

test('opens brouillon.sh and saves it with Cmd+S', async () => {
  const { app, page, home } = await launchApp();
  await openScratch(page);
  const editor = page.getByTestId('editor');
  await expect(editor.locator('.view-lines')).toContainText('Bonjour Forty', { timeout: 10000 });
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Meta+ArrowDown');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('echo test-save');
  await page.keyboard.press('Meta+s');
  await expect(page.getByText('Enregistré ✓')).toBeVisible();
  await expect.poll(() => readFileSync(join(home, 'brouillon.sh'), 'utf8')).toContain('echo test-save');
  await app.close();
});

test('saves the code automatically without Cmd+S', async () => {
  const { app, page, home } = await launchApp();
  await openScratch(page);
  const editor = page.getByTestId('editor');
  await expect(editor.locator('.view-lines')).toContainText('Bonjour Forty', { timeout: 10000 });
  await editor.locator('.view-lines').click();
  await page.keyboard.press('Meta+ArrowDown');
  await page.keyboard.type('echo auto-save');
  await expect.poll(() => readFileSync(join(home, 'brouillon.sh'), 'utf8'), { timeout: 4000 }).toContain('echo auto-save');
  await app.close();
});

test('the workspace fills the window down to the bottom', async () => {
  const { app, page } = await launchApp();
  await openScratch(page);
  const box = await page.locator('main.workspace').boundingBox();
  const height = await page.evaluate(() => window.innerHeight);
  expect(box!.y + box!.height).toBeGreaterThan(height - 20);
  expect(box!.height).toBeGreaterThan(height / 2);
  await app.close();
});
