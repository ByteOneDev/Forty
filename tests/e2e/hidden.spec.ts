import { expect, test } from '@playwright/test';
import { launchApp } from './helpers';

test('tests run the app invisibly: transparent, unfocused, no Dock icon', async () => {
  const { app, page } = await launchApp();
  await page.getByTestId('app-root').waitFor();
  await page.waitForTimeout(500);
  const state = await app.evaluate(({ app: a, BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    return { opacity: w.getOpacity(), focused: w.isFocused(), dock: a.dock?.isVisible() ?? false };
  });
  expect(state).toEqual({ opacity: 0, focused: false, dock: false });
  await app.close();
});
