import { useCallback, useEffect, useState } from 'react';
import { isFirebaseConfigured } from '@/lib/ai/firebase';
import { getDetectionModel } from '@/lib/ai/models';
import { errorMessage, readAiStatus } from '@/lib/ai/status';
import type { AiStatus } from '@/lib/messaging';
import { type AiMode, settingsItem } from '@/lib/storage';
import { useStorageItem } from '../hooks';
import { Card } from './Card';
import { ModelMemory } from './ModelMemory';
import { SmartSwitch } from './SmartSwitch';

export function AiSetup() {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mode = settingsMode(useStorageItem(settingsItem).aiMode);

  const refresh = useCallback(async () => setStatus(await readAiStatus()), []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (status?.state !== 'downloading') return;
    const id = setInterval(() => void refresh(), 3000);
    return () => clearInterval(id);
  }, [status, refresh]);

  // initializeDeviceModel must run on a user click — Chrome requires user activation to download.
  const enable = async () => {
    setError(null);
    setProgress(0);
    try {
      await getDetectionModel().initializeDeviceModel((p) => setProgress(p));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setProgress(null);
      void refresh();
    }
  };

  return (
    <Card title="AI check">
      <p className="text-xs text-slate-600">
        Rules catch IDs, cards and secrets on this device. The AI check adds addresses, salary,
        health details and odd-format numbers.
      </p>
      <AiModePicker />
      {mode === 'hybrid' && <SmartSwitch nano={status?.state ?? 'unavailable'} />}
      {status?.state === 'needs-download' && (
        <button
          type="button"
          onClick={() => void enable()}
          disabled={progress !== null}
          className="mt-3 w-full rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {progress === null ? 'Enable on-device AI' : `Downloading ${Math.round(progress * 100)}%`}
        </button>
      )}
      {progress !== null && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200" aria-hidden>
          <div
            className="h-full bg-emerald-600 transition-all"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      )}
      {status?.state === 'unavailable' && (
        <p className="mt-2 text-xs text-slate-500">{status.reason}</p>
      )}
      {status?.state === 'not-configured' && !isFirebaseConfigured() && (
        <p className="mt-2 text-xs text-slate-500">
          This build has no Firebase config. See README → Setup. Rules-only mode is active.
        </p>
      )}
      {status?.state === 'ready' && <ModelMemory />}
      {error && <p className="mt-2 text-xs text-rose-700">{error}</p>}
    </Card>
  );
}

const MODES: { value: AiMode; label: string; help: string }[] = [
  {
    value: 'on_device',
    label: 'On-device',
    help: 'Most private. Gemini Nano only; without it, rules only.',
  },
  {
    value: 'hybrid',
    label: 'Hybrid',
    help: 'Recommended. Nano when your device has room; when it is busy, the cloud checks a decoy copy.',
  },
  {
    value: 'cloud',
    label: 'Cloud',
    help: 'Saves memory. Nano never loads; the cloud checks a decoy copy.',
  },
];

const settingsMode = (mode: AiMode | undefined): AiMode => mode ?? 'hybrid';

function AiModePicker() {
  const settings = useStorageItem(settingsItem);
  const current = settingsMode(settings.aiMode);
  const help = MODES.find((m) => m.value === current)?.help;
  return (
    <fieldset className="mt-3">
      <legend className="text-xs font-medium text-slate-700">Where the AI check runs</legend>
      <div className="mt-1 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
        {MODES.map((m) => (
          <label
            key={m.value}
            className={`cursor-pointer rounded-md px-2 py-1 text-center text-xs ${
              current === m.value ? 'bg-white font-medium shadow-sm' : 'text-slate-600'
            }`}
          >
            <input
              type="radio"
              name="ai-mode"
              className="sr-only"
              checked={current === m.value}
              onChange={() => void settingsItem.setValue({ ...settings, aiMode: m.value })}
            />
            {m.label}
          </label>
        ))}
      </div>
      <p className={`mt-1 text-xs ${current === 'on_device' ? 'text-slate-500' : 'text-sky-800'}`}>
        {help}
      </p>
    </fieldset>
  );
}
