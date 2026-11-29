import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';
import { TIER1_MATCHES } from './src/lib/sites';

// See https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  outDir: 'dist',
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'Data Privacy Guard',
    description:
      'Warns before you share IDs, financial details or secrets with AI chats. Detects on your device and masks in one click.',
    minimum_chrome_version: '139',
    permissions: [
      'storage',
      'sidePanel',
      'offscreen',
      'scripting',
      'alarms',
      'system.cpu',
      'system.memory',
    ],
    // Tier 1 sites are granted at install. Everything else is opt-in, per site.
    host_permissions: TIER1_MATCHES,
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    action: { default_title: 'Data Privacy Guard' },
    side_panel: { default_path: 'sidepanel.html' },
  },
});
