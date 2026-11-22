import { describe, expect, it } from 'vitest';
import { findSumsUrl, parseSha256Sums, pickRelease } from '../../src/main/update/release';
import { A, B, release, sumsText } from './fixtures/release';

describe('parseSha256Sums', () => {
  it('reads both shasum formats and ignores junk', () => {
    const sums = parseSha256Sums(sumsText());
    expect(sums.size).toBe(2);
    expect(sums.get('Forty-0.2.0-arm64.dmg')).toBe(A);
    expect(sums.get('Forty-0.2.0-x64.dmg')).toBe(B);
  });
  it('lower-cases hashes', () => {
    expect(parseSha256Sums(`${'A'.repeat(64)}  f.dmg`).get('f.dmg')).toBe(A);
  });
});

describe('pickRelease', () => {
  const sums = parseSha256Sums(sumsText());

  it('picks the DMG for this Mac with its hash and notes', () => {
    const fx = release();
    expect(pickRelease(fx, 'arm64', sums)).toEqual({
      version: '0.2.0',
      dmgName: 'Forty-0.2.0-arm64.dmg',
      dmgUrl: fx.assets[0].browser_download_url,
      sha256: A,
      notes: 'Quoi de neuf',
      pageUrl: fx.html_url,
    });
  });

  it('picks the x64 DMG on Intel', () => {
    expect(pickRelease(release(), 'x64', sums)?.dmgName).toBe('Forty-0.2.0-x64.dmg');
  });

  it.each([
    ['a pre-release', release({ prerelease: true })],
    ['a draft', release({ draft: true })],
    ['a release without the arm64 DMG', release({ assets: release().assets.slice(1) })],
    ['HTML instead of JSON', '<html>'],
  ])('ignores %s', (_label, fx) => {
    expect(pickRelease(fx, 'arm64', sums)).toBeNull();
  });

  it('ignores a release whose checksums are missing', () => {
    expect(pickRelease(release(), 'arm64', null)).toBeNull();
    expect(pickRelease(release(), 'arm64', parseSha256Sums(`${B}  Forty-0.2.0-x64.dmg`))).toBeNull();
  });
});

describe('findSumsUrl', () => {
  it('finds SHA256SUMS.txt', () => {
    expect(findSumsUrl(release())).toBe(release().assets[2].browser_download_url);
  });
  it('returns null without it', () => {
    expect(findSumsUrl(release({ assets: release().assets.slice(0, 2) }))).toBeNull();
    expect(findSumsUrl(42)).toBeNull();
  });
});
