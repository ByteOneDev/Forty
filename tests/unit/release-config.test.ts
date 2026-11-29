import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('packaging and release config', () => {
  it('builds ad-hoc signed DMGs per architecture with node-pty unpacked', () => {
    const yml = read('electron-builder.yml');
    expect(yml).toContain('identity: "-"');
    expect(yml).toMatch(/asarUnpack:[\s\S]*node-pty/);
    expect(yml).toContain('artifactName: "Forty-${version}-${arch}.dmg"');
    expect(yml).toContain('appId: io.github.byteonedev.forty');
  });

  it('bundles the course content with the app', () => {
    expect(read('electron-builder.yml')).toMatch(/extraResources:[\s\S]*from: content/);
  });

  it('bundles the guard helper with the app', () => {
    expect(read('electron-builder.yml')).toMatch(/extraResources:[\s\S]*from: resources\/guard[\s\S]*to: guard/);
    expect(read('resources/guard/forty-guard.sh').startsWith('#!/bin/sh\n')).toBe(true);
  });

  it('publishes DMGs with checksums and notes on v* tags', () => {
    const wf = read('.github/workflows/release.yml');
    expect(wf).toContain("tags: ['v[0-9]+.[0-9]+.[0-9]+']");
    expect(wf).toContain('Tag and package.json versions match');
    expect(wf).toContain('shasum -a 256');
    expect(wf).toContain('SHA256SUMS.txt');
    expect(wf).toContain('--notes-file docs/release-notes/$VERSION.md');
  });

  it('declares version 0.1.0 and the dist/release scripts', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.version).toBe('0.1.0');
    expect(pkg.scripts.dist).toBeDefined();
    expect(pkg.scripts.release).toBeDefined();
  });

  it('has first release notes that explain the first launch', () => {
    expect(existsSync('docs/release-notes/0.1.0.md')).toBe(true);
    const notes = read('docs/release-notes/0.1.0.md');
    expect(notes).toContain('Ouvrir quand même');
    // Shown as plain text in the update banner: no markdown markup.
    expect(notes).not.toMatch(/\*\*|`|^#/m);
  });
});
