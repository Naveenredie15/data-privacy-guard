import { ENTITY_INFO } from '@/core/types';
import { sendMessage } from '@/lib/messaging';
import { eventsItem, ledgerItem, MAX_EVENTS } from '@/lib/storage';
import { useStorageItem } from '../hooks';
import { Card } from './Card';

function Stat({ value, label, accent }: { value: number; label: string; accent?: boolean }) {
  return (
    <div
      className={`flex items-baseline gap-1.5 rounded-lg px-3 py-2 ${accent ? 'bg-emerald-50' : 'bg-slate-50'}`}
    >
      <span className={`text-lg font-semibold tabular-nums ${accent ? 'text-emerald-700' : ''}`}>
        {value}
      </span>
      <span className="truncate text-xs text-slate-600" title={label}>
        {label}
      </span>
    </div>
  );
}

export function Ledger() {
  const ledger = useStorageItem(ledgerItem);
  const cloudScans = ledger.cloudScans ?? 0;
  return (
    <Card title="Privacy ledger">
      <div className="grid grid-cols-2 gap-2">
        <Stat value={ledger.itemsDetected} label="Items caught" />
        <Stat value={ledger.itemsMasked} label="Items masked" />
        <Stat value={ledger.onDeviceScans} label="On-device AI calls" />
        <Stat value={ledger.cloudCalls} label="Cloud calls (masked text)" />
        {cloudScans > 0 && <Stat value={cloudScans} label="Cloud AI checks" />}
      </div>
      {cloudScans === 0 ? (
        <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          <strong>0 real values sent to the cloud.</strong> Cloud requests are blocked if any raw
          value remains
          {ledger.cloudCallsBlocked > 0 ? ` (${ledger.cloudCallsBlocked} blocked so far)` : ''}.
        </p>
      ) : (
        <p className="mt-3 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900">
          <strong>0 real values sent to the cloud.</strong> {cloudScans} cloud check
          {cloudScans === 1 ? '' : 's'} saw only a decoy copy: random digits, and random letters for
          capitalised words.
        </p>
      )}
    </Card>
  );
}

const ACTION_LABEL = { detected: 'caught', masked: 'masked', restored: 'restored' } as const;

export function RecentEvents() {
  const events = useStorageItem(eventsItem);
  return (
    <Card
      title="Recent events"
      action={
        events.length > 0 && (
          <button
            type="button"
            onClick={() => void sendMessage('clearEvents')}
            className="rounded-md px-2 py-0.5 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            Clear
          </button>
        )
      }
    >
      {events.length === 0 ? (
        <p className="text-xs text-slate-500">Nothing yet. Events show types only, never values.</p>
      ) : (
        <ul className="max-h-48 space-y-1 overflow-y-auto text-xs">
          {events.map((e) => (
            <li key={`${e.at}-${e.type}-${e.action}`} className="flex justify-between gap-2">
              <span>
                <span className="font-medium">{ENTITY_INFO[e.type]?.label ?? e.type}</span>
                {e.count > 1 ? ` ×${e.count}` : ''} {ACTION_LABEL[e.action]} on {e.site}
              </span>
              <time className="shrink-0 text-slate-400" dateTime={new Date(e.at).toISOString()}>
                {new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </time>
            </li>
          ))}
          <li className="pt-1 text-slate-400">Keeps the last {MAX_EVENTS}.</li>
        </ul>
      )}
    </Card>
  );
}
