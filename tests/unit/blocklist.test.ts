import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hostsListText, loadBlocklist, parseBlocklist } from '../../src/main/guard/blocklist';

const allHosts = async () => new Set((await loadBlocklist(resolve('content'))).services.flatMap((s) => s.hosts));

describe('the shipped blocklist', () => {
  it('blocks the big AI services', async () => {
    const list = await loadBlocklist(resolve('content'));
    expect(list.services.length).toBeGreaterThanOrEqual(10);
    const hosts = await allHosts();
    for (const h of ['chatgpt.com', 'chat.openai.com', 'claude.ai', 'gemini.google.com', 'copilot.microsoft.com',
      'www.perplexity.ai', 'chat.mistral.ai', 'chat.deepseek.com']) {
      expect(hosts, h).toContain(h);
    }
  });

  it('keeps the useful sites open', async () => {
    const hosts = await allHosts();
    for (const h of ['google.com', 'www.google.com', 'github.com', 'api.github.com', 'objects.githubusercontent.com',
      'apple.com', 'developer.apple.com', 'stackoverflow.com', 'man7.org', 'developer.mozilla.org', 'huggingface.co',
      'bing.com', 'www.bing.com', 'microsoft.com']) {
      expect(hosts, h).not.toContain(h);
    }
  });

  it('keeps the API addresses open', async () => {
    const hosts = [...(await allHosts())];
    expect(hosts.filter((h) => h.startsWith('api.') || h.startsWith('console.'))).toEqual([]);
    for (const h of ['api.anthropic.com', 'console.anthropic.com', 'platform.claude.com', 'statsig.anthropic.com',
      'anthropic.com', 'api.openai.com', 'generativelanguage.googleapis.com', 'api.githubcopilot.com']) {
      expect(hosts, h).not.toContain(h);
    }
  });
});

describe('parseBlocklist', () => {
  const one = (hosts: string[]) => ({ services: [{ name: 'X', hosts }] });

  it('refuses a broken list', () => {
    const bad: unknown[] = [
      null, 'x', {}, { services: [] }, { services: 'x' },
      { services: [{ name: '', hosts: ['a.com'] }] },
      { services: [{ name: 'X', hosts: [] }] },
      { services: [{ name: 'X' }] },
      one(['Chat.com']), one(['*.ai']), one(['evil.com 1.2.3.4']), one(['localhost']), one(['a..com']),
      one(['-a.com']), one(['a.com\n']), one([42 as unknown as string]),
      { services: [{ name: 'A', hosts: ['a.com'] }, { name: 'B', hosts: ['a.com'] }] },
    ];
    for (const raw of bad) expect(() => parseBlocklist(raw), JSON.stringify(raw)).toThrow(/^blocklist: /);
  });

  it('keeps a good list as it is', () => {
    const raw = { services: [{ name: 'A', hosts: ['a.ai', 'www.a.ai'] }] };
    expect(parseBlocklist(raw)).toEqual(raw);
  });

  it('writes one sorted host per line', () => {
    expect(hostsListText({ services: [{ name: 'B', hosts: ['b.ai', 'a.ai'] }, { name: 'C', hosts: ['c.ai'] }] }))
      .toBe('a.ai\nb.ai\nc.ai\n');
  });
});
