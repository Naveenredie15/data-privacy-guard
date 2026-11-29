import { useCallback, useEffect, useState } from 'react';
import { type ModelMemory as Memory, sendMessage } from '@/lib/messaging';
import { settingsItem } from '@/lib/storage';
import { useStorageItem } from '../hooks';

const POLL_MS = 5000;

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s ago` : `${Math.round(s / 60)} min ago`;
}

/** Shows whether Gemini Nano is holding memory right now, with a button to free it. */
export function ModelMemory() {
  const [memory, setMemory] = useState<Memory | null>(null);
  const [now, setNow] = useState(Date.now());
  const cloudMode = useStorageItem(settingsItem).aiMode === 'cloud';

  const refresh = useCallback(async () => {
    setMemory(await sendMessage('getModelMemory').catch(() => ({ loaded: false })));
    setNow(Date.now());
  }, []);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(id);
  }, [refresh]);

  const unload = async () => {
    await sendMessage('unloadModel');
    void refresh();
  };

  // Cloud mode never uses Nano, so there is nothing to show.
  if (!memory || cloudMode) return null;
  return (
    <div className="mt-3 rounded-lg border border-slate-200 p-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-medium text-slate-700">
          <span
            className={`h-2 w-2 rounded-full ${memory.loaded ? 'bg-amber-500' : 'bg-slate-300'}`}
            aria-hidden
          />
          {memory.loaded ? 'Model in memory' : 'Model not in memory'}
        </span>
        {memory.loaded && (
          <button
            type="button"
            onClick={() => void unload()}
            className="rounded-md border border-slate-300 px-2 py-0.5 text-slate-700 hover:bg-slate-100"
          >
            Free memory now
          </button>
        )}
      </div>
      <p className="mt-1 text-slate-500">
        {memory.loaded
          ? `Uses a few GB of RAM/GPU memory.${memory.lastUse ? ` Last check ${ago(now - memory.lastUse)}.` : ''} Frees itself 1 min after you leave protected sites, or after 5 min without checks.`
          : 'Loads when you type on a protected site, and frees itself when you leave.'}
      </p>
    </div>
  );
}
