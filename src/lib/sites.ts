/**
 * Tier 1 sites: guarded by default, with reply restore. Host permission is
 * requested at install.
 *
 * Selectors only drive *restore* (finding the assistant's replies). Input
 * detection is generic — it works on any focused textarea or contenteditable —
 * so a site redesign degrades restore, not protection.
 */
export interface SiteAdapter {
  id: string;
  name: string;
  /** Match patterns, https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns */
  matches: string[];
  hostnames: string[];
  /** CSS selectors for assistant reply containers. */
  replySelectors: string[];
}

export const TIER1_SITES: readonly SiteAdapter[] = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    matches: ['https://chatgpt.com/*', 'https://chat.openai.com/*'],
    hostnames: ['chatgpt.com', 'chat.openai.com'],
    replySelectors: ['[data-message-author-role="assistant"]'],
  },
  {
    id: 'gemini',
    name: 'Gemini',
    matches: ['https://gemini.google.com/*'],
    hostnames: ['gemini.google.com'],
    replySelectors: ['model-response', 'message-content'],
  },
  {
    id: 'claude',
    name: 'Claude',
    matches: ['https://claude.ai/*'],
    hostnames: ['claude.ai'],
    replySelectors: ['.font-claude-response', '[data-is-streaming]'],
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    matches: ['https://www.perplexity.ai/*', 'https://perplexity.ai/*'],
    hostnames: ['www.perplexity.ai', 'perplexity.ai'],
    replySelectors: ['.prose'],
  },
  {
    id: 'copilot',
    name: 'Microsoft Copilot',
    matches: ['https://copilot.microsoft.com/*'],
    hostnames: ['copilot.microsoft.com'],
    replySelectors: ['[data-content="ai-message"]'],
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    matches: ['https://chat.deepseek.com/*'],
    hostnames: ['chat.deepseek.com'],
    replySelectors: ['.ds-markdown'],
  },
];

export const TIER1_MATCHES: string[] = TIER1_SITES.flatMap((s) => s.matches);

export function findTier1Site(hostname: string): SiteAdapter | undefined {
  return TIER1_SITES.find((s) => s.hostnames.includes(hostname));
}

/**
 * Normalises user input ("https://github.com/foo", "github.com") into an origin
 * match pattern like `https://github.com/*`. Returns null if invalid.
 */
export function toOriginPattern(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
    return `${url.protocol}//${url.hostname}/*`;
  } catch {
    return null;
  }
}

export function hostnameOfPattern(pattern: string): string {
  return pattern.replace(/^[a-z]+:\/\//, '').replace(/\/\*$/, '');
}
