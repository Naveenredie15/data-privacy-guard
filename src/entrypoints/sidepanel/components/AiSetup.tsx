import { useCallback, useEffect, useState } from 'react';
import { isFirebaseConfigured } from '@/lib/ai/firebase';
import { getDetectionModel } from '@/lib/ai/models';
import { errorMessage, readAiStatus } from '@/lib/ai/status';
import type { AiStatus } from '@/lib/messaging';
import { type AiMode, settingsItem } from '@/lib/storage';
import { useStorageItem } from '../hooks';
import { Card } from './Card';
import { ModelMemory } from './ModelMemory';

const LABEL: Record<AiStatus['state'], { text: string; tone: string }> = {
  ready: { text: 'Ready — on-device', tone: 'bg-emerald-100 text-emerald-800' },
  'needs-download': { text: 'Not downloaded', tone: 'bg-amber-100 text-amber-800' },
  downloading: { text: 'Downloading…', tone: 'bg-sky-100 text-sky-800' },
  unavailable: { text: 'Unavailable', tone: 'bg-slate-200 text-slate-700' },
  'not-configured': { text: 'Not configured', tone: 'bg-slate-200 text-slate-700' },
};

export function AiSetup() {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const label = status ? LABEL[status.state] : null;
  return (
    <Card
      title="On-device AI"
      action={
        label && (
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${label.tone}`}>
            {label.text}
          </span>
        )
      }
    >
      <p className="text-xs text-slate-600">
        The AI check looks for names, addresses, salary and medical details. Rules for IDs, card
        numbers and secrets always run on this device, and those values are never sent anywhere.
      </p>
      <AiModePicker />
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
    label: 'On-device only',
    help: 'Most private. Gemini Nano on this device; if it is missing, rules only.',
  },
  {
    value: 'hybrid',
    label: 'Hybrid',
    help: 'Nano when available; otherwise the cloud model checks a decoy copy: random digits, fake names. It never sees your real values.',
  },
  {
    value: 'cloud',
    label: 'Cloud',
    help: 'Saves memory: Nano is never loaded. The cloud model checks a decoy copy (random digits, fake names) and never sees your real values.',
  },
];

function AiModePicker() {
  const settings = useStorageItem(settingsItem);
  const current = settings.aiMode ?? 'on_device';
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
