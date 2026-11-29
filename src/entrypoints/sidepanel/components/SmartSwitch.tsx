import { useCallback, useEffect, useState } from 'react';
import { memUsedPct } from '@/lib/ai/router';
import { type AiStatus, type RoutePreview, sendMessage } from '@/lib/messaging';
import { tuningItem } from '@/lib/storage';
import { useStorageItem } from '../hooks';

const POLL_MS = 3000;

const SIDE = {
  on_device: { text: 'On-device', tone: 'bg-emerald-100 text-emerald-800' },
  in_cloud: { text: 'Cloud (decoy)', tone: 'bg-sky-100 text-sky-800' },
  rules_only: { text: 'Rules only', tone: 'bg-slate-200 text-slate-700' },
} as const;

/** Live view of hybrid mode's smart switch: the signals and what it would pick now. */
export function SmartSwitch({ nano }: { nano: AiStatus['state'] }) {
  const [preview, setPreview] = useState<RoutePreview | null>(null);
  const tuning = useStorageItem(tuningItem);

  const refresh = useCallback(async () => {
    setPreview(await sendMessage('getRoute', { nano }).catch(() => null));
  }, [nano]);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(id);
  }, [refresh]);

  if (!preview) return null;
  const { decision, load, nanoLoaded, last, limits } = preview;
  const side = SIDE[decision.where];
  const mem = memUsedPct(load);
  // The memory line is where the switch acts: room to load Nano, or (once loaded) Chromium's pressure level.
  const freeLimit = nanoLoaded ? limits.giveWayFreeGb : limits.loadFreeGb;
  const memLimit = Math.max(0, (1 - freeLimit / load.totalMemGb) * 100);

  return (
    <div className="mt-3 rounded-lg border border-slate-200 p-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-slate-700">Smart switch</span>
        <span className={`rounded-full px-2 py-0.5 font-medium ${side.tone}`}>
          Next check: {side.text}
        </span>
      </div>
      {/* On-device reasons repeat the bars below; only explain a cloud pick. */}
      {decision.where !== 'on_device' && (
        <p className="mt-1 text-slate-600">{capitalise(decision.reason)}.</p>
      )}
      <div className="mt-2 space-y-2">
        <LoadBar label="CPU" pct={load.cpuPct} limit={limits.cpuBusyPct} detail="in use" />
        <LoadBar
          label="Memory"
          pct={mem}
          limit={memLimit}
          detail={`used · ${load.freeMemGb.toFixed(1)} GB free${nanoLoaded ? '' : ` (needs ${limits.loadFreeGb} to load)`}`}
        />
        <div className="flex justify-between text-slate-600">
          <span>Model</span>
          <span className={`font-medium ${nano === 'ready' ? 'text-slate-800' : 'text-amber-700'}`}>
            {nanoLoaded ? 'In memory' : nano === 'ready' ? 'Downloaded, not loaded' : 'Not ready'}
          </span>
        </div>
      </div>
      <p className="mt-2 text-slate-500">
        Past the line, the cloud checks a decoy so your apps stay fast. Limits:{' '}
        {tuning.source === 'remote' ? 'Firebase Remote Config' : 'built-in defaults'}.
      </p>
      {last && (
        <p className="mt-2 text-slate-500">
          Last check: {SIDE[last.where].text}
          {last.where !== 'on_device' ? ` — ${last.reason}` : ''}.
        </p>
      )}
    </div>
  );
}

/** Horizontal load bar with a tick at the limit where the switch picks the cloud. */
function LoadBar({
  label,
  pct,
  limit,
  detail,
}: {
  label: string;
  pct: number;
  limit: number;
  detail: string;
}) {
  const value = Math.round(pct);
  const tone =
    value >= limit ? 'bg-rose-500' : value >= limit - 15 ? 'bg-amber-500' : 'bg-emerald-500';
  return (
    <div>
      <div className="flex justify-between text-slate-600">
        <span>{label}</span>
        <span>
          <span className="font-medium text-slate-800">{value}%</span> {detail}
        </span>
      </div>
      {/* Visual only: the value is already in the text row above. */}
      <div className="relative mt-1 h-2 rounded-full bg-slate-200" aria-hidden>
        <div
          className={`h-full rounded-full transition-all duration-500 ${tone}`}
          style={{ width: `${value}%` }}
        />
        <div
          className="absolute -top-0.5 h-3 w-0.5 bg-slate-700"
          style={{ left: `${limit}%` }}
          title={`Above ${Math.round(limit)}%: cloud`}
        />
      </div>
    </div>
  );
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
