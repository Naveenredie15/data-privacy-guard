import { type FormEvent, useState } from 'react';
import { browser } from 'wxt/browser';
import { hostnameOfPattern, TIER1_SITES, toOriginPattern } from '@/lib/sites';
import { settingsItem } from '@/lib/storage';
import { useStorageItem } from '../hooks';
import { Card, Toggle } from './Card';

export function Sites() {
  const settings = useStorageItem(settingsItem);
  const [input, setInput] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const pattern = toOriginPattern(input);
    if (!pattern) {
      setMessage('Enter a site like github.com');
      return;
    }
    // Must run inside the click handler: Chrome only shows the prompt on a user gesture.
    const granted = await browser.permissions.request({ origins: [pattern] });
    if (!granted) {
      setMessage('Permission was not granted.');
      return;
    }
    const current = await settingsItem.getValue();
    if (!current.tier2Sites.includes(pattern)) {
      await settingsItem.setValue({ ...current, tier2Sites: [...current.tier2Sites, pattern] });
    }
    setInput('');
    setMessage(`Added ${hostnameOfPattern(pattern)}. Reload open tabs of that site.`);
  };

  const remove = async (pattern: string) => {
    const current = await settingsItem.getValue();
    await settingsItem.setValue({
      ...current,
      tier2Sites: current.tier2Sites.filter((p) => p !== pattern),
    });
    await browser.permissions.remove({ origins: [pattern] }).catch(() => undefined);
  };

  return (
    <Card
      title="Sites"
      action={
        <Toggle
          label="Guard enabled"
          checked={settings.enabled}
          onChange={(enabled) => void settingsItem.setValue({ ...settings, enabled })}
        />
      }
    >
      <h3 className="text-xs font-medium text-slate-500">AI chats — warn, mask, restore replies</h3>
      <ul className="mt-1 flex flex-wrap gap-1">
        {TIER1_SITES.map((s) => (
          <li key={s.id} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">
            {s.name}
          </li>
        ))}
      </ul>

      <h3 className="mt-3 text-xs font-medium text-slate-500">
        Other sites you added — warn and mask
      </h3>
      {settings.tier2Sites.length > 0 && (
        <ul className="mt-1 space-y-1">
          {settings.tier2Sites.map((p) => (
            <li key={p} className="flex items-center justify-between text-xs">
              <span>{hostnameOfPattern(p)}</span>
              <button
                type="button"
                onClick={() => void remove(p)}
                className="text-rose-700 hover:underline"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(e) => void add(e)} className="mt-2 flex gap-2">
        <label className="sr-only" htmlFor="site-input">
          Site to guard
        </label>
        <input
          id="site-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="github.com"
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-sm focus:border-slate-500 focus:outline-none"
        />
        <button
          type="submit"
          className="rounded-lg border border-slate-300 px-3 text-sm hover:bg-slate-50"
        >
          Add
        </button>
      </form>
      {message && <p className="mt-1 text-xs text-slate-600">{message}</p>}
    </Card>
  );
}
