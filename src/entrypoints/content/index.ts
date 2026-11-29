import { defineContentScript } from 'wxt/utils/define-content-script';
import { ComposerGuard } from '@/content/guard';
import { findTier1Site, TIER1_MATCHES } from '@/lib/sites';
import { enabledGroups, settingsItem } from '@/lib/storage';

declare global {
  interface Window {
    __dataPrivacyGuardLoaded?: boolean;
  }
}

/**
 * Statically injected on Tier 1 sites. The background also registers this same
 * file at runtime for Tier 2 sites the user turns on.
 */
export default defineContentScript({
  matches: TIER1_MATCHES,
  runAt: 'document_idle',
  async main(ctx) {
    if (window.__dataPrivacyGuardLoaded) return;
    window.__dataPrivacyGuardLoaded = true;

    const adapter = findTier1Site(location.hostname);
    let guard: ComposerGuard | null = null;

    const apply = (settings: Awaited<ReturnType<typeof settingsItem.getValue>>) => {
      if (!settings.enabled) {
        guard?.stop();
        guard = null;
        return;
      }
      if (guard) {
        guard.setGroups(enabledGroups(settings));
        return;
      }
      guard = new ComposerGuard({
        site: location.hostname,
        adapter,
        groups: enabledGroups(settings),
      });
      guard.start();
    };

    apply(await settingsItem.getValue());
    const unwatch = settingsItem.watch((s) => apply(s));

    ctx.onInvalidated(() => {
      unwatch();
      guard?.stop();
      window.__dataPrivacyGuardLoaded = false;
    });
  },
});
