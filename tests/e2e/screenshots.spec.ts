import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@playwright/test';
import { THEME_IDS } from '../../src/shared/types';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import { launchApp, openScratch } from './helpers';

// Manual visual check: SCREENSHOTS_DIR=/some/dir npx playwright test screenshots
const dir = process.env.SCREENSHOTS_DIR;

for (const themeId of THEME_IDS) {
  test(`screenshot ${themeId}`, async () => {
    test.skip(!dir, 'set SCREENSHOTS_DIR to take screenshots');
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const userData = mkdtempSync(join(tmpdir(), 'forty-shot-'));
    writeFileSync(join(userData, 'settings.json'), JSON.stringify({ ...DEFAULT_SETTINGS, themeId }));
    const { app, page } = await launchApp({ FORTY_USER_DATA: userData });
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(dir!, `forty-${themeId}-map.png`) });
    await openScratch(page);
    await page.getByTestId('editor').locator('.view-lines').waitFor();
    await page.getByTestId('terminal').click();
    await page.keyboard.type('ls -la');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(dir!, `forty-${themeId}.png`) });
    await app.close();
  });
}

test('screenshot course screens', async () => {
  test.skip(!dir, 'set SCREENSHOTS_DIR to take screenshots');
  const { app, page } = await launchApp();
  await page.getByRole('button', { name: /Shell 00/ }).click();
  await page.getByRole('heading', { name: /Shell 00/ }).waitFor();
  await page.screenshot({ path: join(dir!, 'forty-module.png') });
  await page.getByRole('button', { name: /Ton premier fichier/ }).click();
  await page.getByRole('heading', { name: 'Ton premier fichier' }).waitFor();
  await page.getByRole('button', { name: /echo "Salut"/ }).click();
  await page.getByRole('button', { name: '💡 Je bloque' }).click();
  await page.getByRole('button', { name: '✓ Vérifier' }).click();
  await page.getByText('❌').first().waitFor();
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(dir!, 'forty-mission.png') });
  await app.close();
});

test('screenshot Shell 00 tar mission and Shell 01', async () => {
  test.skip(!dir, 'set SCREENSHOTS_DIR to take screenshots');
  const { mkdtempSync, mkdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const userData = mkdtempSync(join(tmpdir(), 'forty-shot-'));
  mkdirSync(userData, { recursive: true });
  const done = { done: true, hintsShown: 0, steps: [] };
  const missions: Record<string, unknown> = {};
  for (let i = 0; i < 10; i++) missions[`shell/shell00/ex0${i}`] = done;
  for (let i = 0; i < 4; i++) missions[`shell/shell01/ex0${i}`] = done;
  writeFileSync(join(userData, 'progress.json'), JSON.stringify({
    version: 1, missions, modules: { 'shell/shell00': { runs: [], validated: true } },
  }));
  const { app, page } = await launchApp({ FORTY_USER_DATA: userData });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(dir!, 'forty-map-shell.png') });
  await page.getByRole('button', { name: /Shell 00/ }).click();
  await page.getByRole('button', { name: /ex04/ }).click();
  await page.getByRole('button', { name: '✓ Vérifier' }).waitFor();
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(dir!, 'forty-shell00-ex04.png') });
  await page.getByRole('button', { name: 'Shell 00 — Premiers pas' }).click();
  await page.getByRole('button', { name: /ex09/ }).click();
  await page.getByText('Fichiers fournis :').scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(dir!, 'forty-shell00-ex09-fournis.png') });
  await app.close();

  const second = await launchApp({ FORTY_USER_DATA: userData });
  const p2 = second.page;
  await p2.getByRole('button', { name: /Shell 01/ }).click();
  await p2.getByRole('heading', { name: /Shell 01/ }).waitFor();
  await p2.waitForTimeout(500);
  await p2.screenshot({ path: join(dir!, 'forty-shell01-module.png') });
  await p2.getByRole('button', { name: /ex04/ }).click();
  await p2.getByRole('button', { name: '✓ Vérifier' }).waitFor();
  await p2.waitForTimeout(800);
  await p2.screenshot({ path: join(dir!, 'forty-shell01-ex04.png') });
  await second.app.close();
});
