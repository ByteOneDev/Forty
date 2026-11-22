// Renders the brand SVGs to the PNGs electron-builder needs.
// Usage: npm run assets   (runs this file with Electron)
const { app, BrowserWindow } = require('electron');
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const jobs = [
  { svg: 'assets/brand/app-icon.svg', out: 'build/icon.png', width: 1024, height: 1024 },
  { svg: 'assets/brand/dmg-background.svg', out: 'build/background.png', width: 540, height: 380 },
  { svg: 'assets/brand/dmg-background.svg', out: 'build/background@2x.png', width: 1080, height: 760 },
];

async function render(win, { svg, out, width, height }) {
  const data = Buffer.from(readFileSync(join(root, svg))).toString('base64');
  const html = `<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden">
    <img src="data:image/svg+xml;base64,${data}" width="${width}" height="${height}" style="display:block"></body></html>`;
  win.setContentSize(width, height);
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await win.webContents.executeJavaScript('document.images[0].decode().then(() => new Promise(r => setTimeout(r, 200)))');
  const image = await win.webContents.capturePage({ x: 0, y: 0, width, height });
  const png = image.resize({ width, height }).toPNG();
  mkdirSync(join(root, 'build'), { recursive: true });
  writeFileSync(join(root, out), png);
  console.log(`${out} ${width}x${height}`);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  // One window for every job: spawning several renderers in a row is flaky here.
  const win = new BrowserWindow({
    width: 1024, height: 1024, show: false, frame: false, transparent: true, useContentSize: true,
    enableLargerThanScreen: true, webPreferences: { offscreen: true },
  });
  for (const job of jobs) await render(win, job);
  win.destroy();
  app.quit();
});
