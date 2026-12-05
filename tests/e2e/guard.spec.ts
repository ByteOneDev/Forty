import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp } from './helpers';

const newRoot = () => mkdtempSync(join(tmpdir(), 'forty-guard-e2e-'));
const hosts = (root: string) => readFileSync(join(root, 'etc', 'hosts'), 'utf8');
const badge = (page: Page) => page.locator('.topbar .guard-badge');
const settings = (page: Page) => page.getByRole('dialog', { name: 'Réglages' });

async function block(page: Page) {
  await badge(page).click();
  await settings(page).getByRole('button', { name: "Bloquer les sites d'IA" }).click();
  await expect(settings(page).locator('.guard-message')).toContainText("C'est fait");
  await expect(badge(page)).toHaveText('🛡 IA bloquée');
}

test('blocks the AI sites from the top bar, and the block stays on', async () => {
  const root = newRoot();
  const first = await launchApp({ FORTY_GUARD_TEST_ROOT: root });
  await expect(badge(first.page)).toHaveText("Bloquer l'IA");
  await block(first.page);
  expect(hosts(root)).toContain('0.0.0.0 chatgpt.com');
  expect(hosts(root).startsWith('127.0.0.1\tlocalhost\n')).toBe(true);
  await first.app.close();

  const second = await launchApp({ FORTY_GUARD_TEST_ROOT: root, FORTY_HOME: first.home, FORTY_USER_DATA: first.userData });
  await expect(badge(second.page)).toHaveText('🛡 IA bloquée');
  await second.app.close();
});

test('cuts internet for a minute and gives it back', async () => {
  const root = newRoot();
  const { app, page } = await launchApp({ FORTY_GUARD_TEST_ROOT: root });
  await block(page);
  const dialog = settings(page);
  await dialog.getByRole('button', { name: 'Essayer : couper internet 1 minute' }).click();
  await expect(badge(page)).toHaveText('🌐 Internet coupé');
  await expect(dialog).toContainText("Internet est coupé jusqu'à");
  await expect(dialog.getByRole('button', { name: 'Enlever le blocage' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Rétablir internet' }).click();
  await expect(dialog.locator('.guard-message')).toHaveText('Internet est revenu ✓');
  await expect(badge(page)).toHaveText('🛡 IA bloquée');
  expect(readFileSync(join(root, 'calls.log'), 'utf8')).toContain('pfctl -X 4242');
  await app.close();
});

test('gives internet back when Forty is killed', async () => {
  const root = newRoot();
  const { app, page } = await launchApp({ FORTY_GUARD_TEST_ROOT: root });
  await block(page);
  await settings(page).getByRole('button', { name: 'Essayer : couper internet 1 minute' }).click();
  await expect(badge(page)).toHaveText('🌐 Internet coupé');
  const until = join(root, 'run', 'forty-guard', 'until');
  expect(existsSync(until)).toBe(true);
  app.process().kill('SIGKILL');
  await expect.poll(() => existsSync(until) || existsSync(join(root, 'pf-anchor')), { timeout: 8_000 }).toBe(false);
});

test('a cancelled password changes nothing', async () => {
  const root = newRoot();
  const { app, page } = await launchApp({ FORTY_GUARD_TEST_ROOT: root });
  await expect(badge(page)).toHaveText("Bloquer l'IA");
  const before = hosts(root);
  writeFileSync(join(root, 'cancel'), '');
  await badge(page).click();
  await settings(page).getByRole('button', { name: "Bloquer les sites d'IA" }).click();
  await expect(settings(page).locator('.guard-message')).toHaveText("Tu as annulé : rien n'a changé.");
  expect(hosts(root)).toBe(before);
  await expect(badge(page)).toHaveText("Bloquer l'IA");
  await app.close();
});

test('removes the block with the password', async () => {
  const root = newRoot();
  const { app, page } = await launchApp({ FORTY_GUARD_TEST_ROOT: root });
  await block(page);
  await settings(page).getByRole('button', { name: 'Enlever le blocage' }).click();
  await settings(page).getByRole('button', { name: 'Oui, enlever le blocage' }).click();
  await expect(settings(page).locator('.guard-message')).toHaveText('Le blocage est enlevé.');
  await expect(badge(page)).toHaveText("Bloquer l'IA");
  expect(hosts(root)).not.toContain('Forty: AI block');
  await app.close();
});
