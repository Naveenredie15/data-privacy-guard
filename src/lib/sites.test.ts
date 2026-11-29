import { describe, expect, it } from 'vitest';
import { findTier1Site, hostnameOfPattern, TIER1_SITES, toOriginPattern } from './sites';

describe('toOriginPattern', () => {
  it.each([
    ['github.com', 'https://github.com/*'],
    ['https://github.com/org/repo?x=1', 'https://github.com/*'],
    ['http://intranet.example.org', 'http://intranet.example.org/*'],
    ['  mail.google.com  ', 'https://mail.google.com/*'],
  ])('%s → %s', (input, expected) => expect(toOriginPattern(input)).toBe(expected));

  it.each(['', 'not a site', 'ftp://x.com', 'javascript:alert(1)'])('rejects %j', (input) => {
    expect(toOriginPattern(input)).toBeNull();
  });
});

describe('tier 1 sites', () => {
  it('every site has matches, hostnames and reply selectors', () => {
    for (const s of TIER1_SITES) {
      expect(s.matches.length).toBeGreaterThan(0);
      expect(s.hostnames.length).toBeGreaterThan(0);
      expect(s.replySelectors.length).toBeGreaterThan(0);
    }
  });
  it('finds sites by hostname', () => {
    expect(findTier1Site('chatgpt.com')?.id).toBe('chatgpt');
    expect(findTier1Site('example.com')).toBeUndefined();
  });
  it('hostnameOfPattern', () =>
    expect(hostnameOfPattern('https://github.com/*')).toBe('github.com'));
});
