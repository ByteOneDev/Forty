import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp } from './helpers';

test('the map shows Shell 00 open and Shell 01 locked', async () => {
  const { app, page } = await launchApp();
  const shell = page.getByRole('region', { name: 'Shell' });
  await expect(shell.getByRole('button', { name: /Shell 00 — Premiers pas/ })).toBeEnabled();
  await expect(shell.getByRole('button', { name: /Shell 01 — Scripts et tuyaux/ })).toBeDisabled();
  await app.close();
});

test('Shell 00: ex00 from the terminal to the next mission', async () => {
  const { app, page } = await launchApp();
  await page.getByRole('button', { name: /Shell 00/ }).click();
  await page.getByRole('button', { name: /ex00/ }).click();
  await expect(page.getByRole('heading', { name: 'Ton premier fichier' })).toBeVisible();
  await page.getByTestId('terminal').click();
  await page.keyboard.type('echo "Z" > z');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: '✓ Vérifier' }).click();
  await expect(page.getByText('Bravo ! Mission réussie.')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Mission suivante →' }).click();
  await expect(page.getByRole('heading', { name: 'Des tiroirs dans des tiroirs' })).toBeVisible();
  await app.close();
});

test('Shell 00: ex09 shows its provided files and creates them', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'forty-data-'));
  const missions: Record<string, unknown> = {};
  for (let i = 0; i < 9; i++) missions[`shell/shell00/ex0${i}`] = { done: true, hintsShown: 0, steps: [] };
  mkdirSync(userData, { recursive: true });
  writeFileSync(join(userData, 'progress.json'), JSON.stringify({ version: 1, missions, modules: {} }));
  const { app, page, home } = await launchApp({ FORTY_USER_DATA: userData });
  await page.getByRole('button', { name: /Shell 00/ }).click();
  await page.getByRole('button', { name: /ex09/ }).click();
  await expect(page.getByRole('heading', { name: 'Réparer avec un patch' })).toBeVisible();
  await expect(page.getByText('Fichiers fournis :')).toBeVisible();
  await expect(page.getByText('~/Forty/shell/shell00/fournis/ex09', { exact: true })).toBeVisible();
  expect(existsSync(join(home, 'shell/shell00/fournis/ex09/a'))).toBe(true);
  await app.close();
});
