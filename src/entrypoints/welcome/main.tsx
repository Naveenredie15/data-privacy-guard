import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ComposerGuard } from '@/content/guard';
import { enabledGroups, settingsItem } from '@/lib/storage';
import '../sidepanel/style.css';
import { TryIt } from './TryIt';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <TryIt />
    </StrictMode>,
  );
}

// The same guard that runs on ChatGPT, Gemini, Claude… now on this practice chat.
void settingsItem.getValue().then((settings) => {
  const guard = new ComposerGuard({
    site: 'Try-it page',
    adapter: {
      id: 'try-it',
      name: 'Try-it page',
      matches: [],
      hostnames: [],
      replySelectors: ['[data-demo-reply]'],
    },
    groups: enabledGroups(settings),
  });
  guard.start();
  settingsItem.watch((s) => guard.setGroups(enabledGroups(s)));
});
