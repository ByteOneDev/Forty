export const A = 'a'.repeat(64);
export const B = 'b'.repeat(64);

export function release(over: Record<string, unknown> = {}, tag = 'v0.2.0') {
  const v = tag.replace(/^v/, '');
  const base = 'https://github.com/ByteOneDev/Forty/releases/download/' + tag;
  return {
    tag_name: tag,
    draft: false,
    prerelease: false,
    body: 'Quoi de neuf',
    html_url: 'https://github.com/ByteOneDev/Forty/releases/tag/' + tag,
    assets: [
      { name: `Forty-${v}-arm64.dmg`, browser_download_url: `${base}/Forty-${v}-arm64.dmg` },
      { name: `Forty-${v}-x64.dmg`, browser_download_url: `${base}/Forty-${v}-x64.dmg` },
      { name: 'SHA256SUMS.txt', browser_download_url: `${base}/SHA256SUMS.txt` },
    ],
    ...over,
  };
}

export const sumsText = (v = '0.2.0') => `${A}  Forty-${v}-arm64.dmg\n${B} *Forty-${v}-x64.dmg\njunk line\n`;
