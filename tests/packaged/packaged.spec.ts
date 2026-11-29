import { execSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

const APPS = {
  arm64: join(process.cwd(), 'dist/mac-arm64/Forty.app/Contents/MacOS/Forty'),
  x64: join(process.cwd(), 'dist/mac/Forty.app/Contents/MacOS/Forty'),
};
const hasRosetta = (() => {
  try { execSync('arch -x86_64 /usr/bin/true', { stdio: 'ignore' }); return true; } catch { return false; }
})();

for (const [arch, executablePath] of Object.entries(APPS)) {
test(`the installed ${arch} app opens, shows the logo and runs a real terminal`, async () => {
  test.skip(arch === 'x64' && process.arch === 'arm64' && !hasRosetta, 'Rosetta is needed to run the Intel build');
  const app = await electron.launch({
    executablePath,
    env: {
      ...process.env,
      FORTY_HOME: mkdtempSync(join(tmpdir(), 'forty-home-')),
      FORTY_USER_DATA: mkdtempSync(join(tmpdir(), 'forty-data-')),
      FORTY_UPDATE_FEED: 'http://127.0.0.1:9/none',
      FORTY_HIDDEN: '1',
    } as Record<string, string>,
  });
  const page = await app.firstWindow();
  expect(await page.title()).toBe('Forty');
  // Rosetta (Intel build on Apple chips) makes the first render slow.
  await expect(page.getByRole('img', { name: 'Forty' })).toBeVisible({ timeout: 20_000 });
  // The course files are bundled in the app's Resources.
  await expect(page.getByRole('region', { name: 'Shell' })).toContainText('Ouvert', { timeout: 10_000 });
  await expect(page.getByRole('region', { name: 'Shell' })).toContainText('Shell 00 — Premiers pas');
  await expect(page.getByRole('region', { name: 'Shell' })).toContainText('Shell 01 — Scripts et tuyaux');
  // The AI-block helper ships in the Resources; hidden runs use the guard's test mode.
  expect(existsSync(join(executablePath, '../../Resources/guard/forty-guard.sh'))).toBe(true);
  await expect(page.locator('.topbar .guard-badge')).toHaveText("Bloquer l'IA");
  await page.getByRole('button', { name: /Brouillon/ }).click();
  await page.getByTestId('terminal').click();
  await page.keyboard.type('echo packaged-ok');
  await page.keyboard.press('Enter');
  await expect.poll(
    async () => (await page.getByTestId('terminal').locator('.xterm-rows').innerText()).match(/packaged-ok/g)?.length ?? 0,
    { timeout: 10_000 },
  ).toBeGreaterThanOrEqual(2);
  await app.close();
});
}
