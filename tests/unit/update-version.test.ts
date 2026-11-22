import { describe, expect, it } from 'vitest';
import { isNewer, parseVersion } from '../../src/main/update/version';

describe('parseVersion', () => {
  it('accepts a v prefix', () => expect(parseVersion('v0.2.0')).toEqual([0, 2, 0]));
  it('rejects pre-releases', () => expect(parseVersion('0.2.0-beta.1')).toBeNull());
  it('rejects garbage', () => expect(parseVersion('banana')).toBeNull());
});

describe('isNewer', () => {
  it('compares numerically, not as text', () => expect(isNewer('0.10.0', '0.9.9')).toBe(true));
  it('treats v0.2.0 and 0.2.0 as equal', () => expect(isNewer('v0.2.0', '0.2.0')).toBe(false));
  it('is false for an older version', () => expect(isNewer('0.1.0', '0.2.0')).toBe(false));
  it('is false when a version cannot be read', () => expect(isNewer('x', '0.1.0')).toBe(false));
});
