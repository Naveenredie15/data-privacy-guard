import { useCallback, useEffect, useState } from 'react';
import { isFirebaseConfigured } from '@/lib/ai/firebase';
import { getDetectionModel } from '@/lib/ai/models';
import { errorMessage, readAiStatus } from '@/lib/ai/status';
import type { AiStatus } from '@/lib/messaging';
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
        Gemini Nano checks for names, addresses, salary and medical details. It runs only on this
        device. If it is off, rules still catch IDs, card numbers and secrets — nothing falls back
        to the cloud.
      </p>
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
