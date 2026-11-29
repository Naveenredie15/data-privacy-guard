import { useCallback, useEffect, useState } from 'react';
import { type ModelMemory as Memory, sendMessage } from '@/lib/messaging';
import { settingsItem } from '@/lib/storage';
import { useStorageItem } from '../hooks';
import { Toggle } from './Card';

const POLL_MS = 5000;

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s ago` : `${Math.round(s / 60)} min ago`;
}

/**
 * On-device mode only: shows whether Gemini Nano is holding memory, with a
 * toggle to load it now or free it. Hybrid manages memory itself (smart switch);
 * Cloud mode never loads Nano.
 */
export function ModelMemory() {
  const [memory, setMemory] = useState<Memory | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const onDevice = useStorageItem(settingsItem).aiMode === 'on_device';

  const refresh = useCallback(async () => {
    setMemory(await sendMessage('getModelMemory').catch(() => ({ loaded: false })));
    setNow(Date.now());
  }, []);

  useEffect(() => {
    if (!onDevice) return;
    void refresh();
    const id = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(id);
  }, [refresh, onDevice]);

  const toggle = async (on: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (on) {
        const res = await sendMessage('loadModel');
        if (!res.ok) setError(res.reason);
      } else {
        await sendMessage('unloadModel');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  if (!memory || !onDevice) return null;
  return (
    <div className="mt-3 rounded-lg border border-slate-200 p-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-medium text-slate-700">
          <span
            className={`h-2 w-2 rounded-full ${memory.loaded ? 'bg-amber-500' : 'bg-slate-300'}`}
            aria-hidden
          />
          {busy
            ? memory.loaded
              ? 'Freeing memory…'
              : 'Loading model…'
            : memory.loaded
              ? 'Model in memory'
              : 'Model not in memory'}
        </span>
        <Toggle
          label="Keep the on-device model in memory"
          checked={memory.loaded}
          disabled={busy}
          onChange={(on) => void toggle(on)}
        />
      </div>
      <p className="mt-1 text-slate-500">
        {memory.loaded
          ? `Uses a few GB.${memory.lastUse ? ` Last check ${ago(now - memory.lastUse)}.` : ''} Frees itself when you leave protected sites.`
          : 'Loads when you type on a protected site.'}
      </p>
      {error && <p className="mt-1 text-rose-700">{error}</p>}
    </div>
  );
}
