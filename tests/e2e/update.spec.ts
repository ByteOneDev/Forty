import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp } from './helpers';

const files: Record<string, Buffer> = {
  'Forty-9.9.9-arm64.dmg': Buffer.from('arm64 dmg'),
  'Forty-9.9.9-x64.dmg': Buffer.from('x64 dmg'),
};
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

async function feedServer(mode: 'ok' | 'broken'): Promise<{ server: Server; feed: string }> {
  const server = createServer((req, res) => {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    if (mode === 'broken') { res.writeHead(500); res.end('boom'); return; }
    if (req.url === '/latest') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({
        tag_name: 'v9.9.9', draft: false, prerelease: false, body: 'Quoi de neuf : un test.',
        html_url: `${base}/page`,
        assets: [...Object.keys(files), 'SHA256SUMS.txt'].map((name) => ({ name, browser_download_url: `${base}/${name}` })),
      }));
      return;
    }
    if (req.url === '/SHA256SUMS.txt') {
      res.end(Object.entries(files).map(([n, b]) => `${sha(b)}  ${n}`).join('\n'));
      return;
    }
    const f = files[(req.url ?? '').slice(1)];
    if (f) { res.end(f); return; }
    res.writeHead(404); res.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { server, feed: `http://127.0.0.1:${(server.address() as AddressInfo).port}/latest` };
}

const env = (feed: string) => ({ FORTY_UPDATE_FEED: feed, FORTY_DOWNLOADS: mkdtempSync(join(tmpdir(), 'forty-dl-')) });

test('shows the installed version in Réglages', async () => {
  const { server, feed } = await feedServer('ok');
  const { app, page } = await launchApp(env(feed));
  await page.getByRole('button', { name: 'Réglages' }).click();
  await expect(page.getByText('Version 0.1.0')).toBeVisible();
  await app.close();
  server.close();
});

test('finds a new version and lets you postpone it', async () => {
  const { server, feed } = await feedServer('ok');
  const { app, page } = await launchApp(env(feed));
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('button', { name: 'Chercher une mise à jour' }).click();
  await expect(page.getByText('Nouvelle version 9.9.9 disponible')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Plus tard' }).click();
  await expect(page.getByText('Nouvelle version 9.9.9 disponible')).toBeHidden();
  await app.close();
  server.close();
});

test('says when it cannot check', async () => {
  const { server, feed } = await feedServer('broken');
  const { app, page } = await launchApp(env(feed));
  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('button', { name: 'Chercher une mise à jour' }).click();
  await expect(page.getByText("Impossible de vérifier pour l'instant.")).toBeVisible();
  await app.close();
  server.close();
});

test('turns automatic checks off and remembers it', async () => {
  const { server, feed } = await feedServer('ok');
  const first = await launchApp(env(feed));
  await first.page.getByRole('button', { name: 'Réglages' }).click();
  const box = first.page.getByLabel('Vérifier automatiquement');
  await expect(box).toBeChecked();
  await box.uncheck();
  await first.page.waitForTimeout(500);
  await first.app.close();
  const second = await launchApp({ ...env(feed), FORTY_HOME: first.home, FORTY_USER_DATA: first.userData });
  await second.page.getByRole('button', { name: 'Réglages' }).click();
  await expect(second.page.getByLabel('Vérifier automatiquement')).not.toBeChecked();
  await second.app.close();
  server.close();
});
