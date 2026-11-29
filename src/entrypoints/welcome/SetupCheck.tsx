import { useCallback, useEffect, useState } from 'react';
import { getDetectionModel } from '@/lib/ai/models';
import { errorMessage, readAiStatus } from '@/lib/ai/status';
import type { AiStatus } from '@/lib/messaging';
import { type AiMode, settingsItem } from '@/lib/storage';
import { useStorageItem } from '../sidepanel/hooks';

/**
 * Shows only when there is something to do: offer the Gemini Nano download (it
 * needs a click), or, if this device can't run it, ask: cloud (decoy) or rules only.
 */
export function SetupCheck() {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const settings = useStorageItem(settingsItem);

  const refresh = useCallback(async () => setStatus(await readAiStatus()), []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (status?.state !== 'downloading') return;
    const id = setInterval(() => void refresh(), 3000);
    return () => clearInterval(id);
  }, [status, refresh]);

  // Chrome only starts the download from a user click.
  const download = async () => {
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

  const choose = (aiMode: AiMode) => void settingsItem.setValue({ ...settings, aiMode });
  // On-device mode never uses the cloud, so the wait is rules only.
  const meanwhile =
    settings.aiMode === 'on_device' ? 'only the rules check' : 'the cloud checks a decoy copy';

  // Ready, or no cloud config: nothing to do here, so stay out of the way.
  if (!status || status.state === 'ready' || status.state === 'not-configured') return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <h2 className="mb-1 font-semibold">AI check</h2>
      {status.state !== 'unavailable' && (
        <div className="mt-3 text-xs">
          <p className="text-emerald-800">This device can run Gemini Nano.</p>
          {status.state === 'needs-download' && (
            <>
              <button
                type="button"
                onClick={() => void download()}
                disabled={progress !== null}
                className="mt-2 w-full rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {progress === null
                  ? 'Download Gemini Nano'
                  : `Downloading ${Math.round(progress * 100)}%`}
              </button>
              <p className="mt-1 text-slate-500">
                One-time, a few GB. Until it's done, {meanwhile}.
              </p>
            </>
          )}
          {status.state === 'downloading' && progress === null && (
            <p className="mt-1 text-slate-500">
              Downloading. Until it's done, {meanwhile}.
            </p>
          )}
          {progress !== null && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200" aria-hidden>
              <div
                className="h-full bg-emerald-600 transition-all"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
          )}
        </div>
      )}

      {status.state === 'unavailable' && (
        <div className="mt-3 text-xs">
          <p className="text-rose-800">Can't run Gemini Nano: {status.reason}</p>
          <p className="mt-2 font-medium text-slate-700">Choose how the AI check runs:</p>
          <div className="mt-1 grid gap-1">
            <Choice
              picked={settings.aiMode !== 'on_device'}
              title="Cloud (recommended)"
              help="The cloud checks a decoy copy. Real values stay here."
              onPick={() => choose('cloud')}
            />
            <Choice
              picked={settings.aiMode === 'on_device'}
              title="Rules only"
              help="Nothing goes to the cloud. Addresses and health details aren't caught."
              onPick={() => choose('on_device')}
            />
          </div>
        </div>
      )}

      {error && <p className="mt-2 text-xs text-rose-700">{error}</p>}
    </div>
  );
}

function Choice({
  picked,
  title,
  help,
  onPick,
}: {
  picked: boolean;
  title: string;
  help: string;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      onClick={onPick}
      className={`rounded-lg border px-2 py-1.5 text-left ${
        picked ? 'border-slate-900 bg-slate-50' : 'border-slate-200 hover:bg-slate-50'
      }`}
    >
      <span className="font-medium text-slate-800">{title}</span>
      <span className="block text-slate-500">{help}</span>
    </button>
  );
}
