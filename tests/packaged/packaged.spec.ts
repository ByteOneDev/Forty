import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

const APP = join(process.cwd(), 'dist/mac-arm64/Forty.app/Contents/MacOS/Forty');

test('the installed app opens, shows the logo and runs a real terminal', async () => {
  const app = await electron.launch({
    executablePath: APP,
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
  await expect(page.getByRole('img', { name: 'Forty' })).toBeVisible();
  await page.getByTestId('terminal').click();
  await page.keyboard.type('echo packaged-ok');
  await page.keyboard.press('Enter');
  await expect.poll(
    async () => (await page.getByTestId('terminal').locator('.xterm-rows').innerText()).match(/packaged-ok/g)?.length ?? 0,
    { timeout: 10_000 },
  ).toBeGreaterThanOrEqual(2);
  await app.close();
});
