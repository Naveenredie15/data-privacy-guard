import { useState } from 'react';
import { scanWithRules, verifyAiCandidates } from '@/core/engine';
import { applyReplacements, PlaceholderVault, planReplacements } from '@/core/masking';
import { safeRewrite } from '@/lib/ai/assist';
import { detectContext } from '@/lib/ai/detect';
import { errorMessage, readAiStatus } from '@/lib/ai/status';
import { type InferenceOrigin, sendMessage } from '@/lib/messaging';
import { settingsItem } from '@/lib/storage';
import { useStorageItem } from '../hooks';
import { Card } from './Card';

type Result = { masked: string; rewrite?: string; source?: InferenceOrigin; note?: string };

export function SafeRewrite() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [preferCloud, setPreferCloud] = useState(false);
  const aiMode = useStorageItem(settingsItem).aiMode ?? 'hybrid';
  const [result, setResult] = useState<Result | null>(null);

  const run = async () => {
    setBusy(true);
    setResult(null);
    try {
      // 1. Detect: rules on this device, then the AI check where settings say.
      const rules = scanWithRules(text);
      // Hybrid: ask the smart switch whether running Nano is safe right now.
      let mode = aiMode;
      let switchSaysCloud = false;
      let rulesOnly = false;
      if (aiMode === 'hybrid') {
        const { state } = await readAiStatus();
        const preview = await sendMessage('getRoute', { nano: state }).catch(() => null);
        switchSaysCloud = preview?.decision.where === 'in_cloud';
        if (switchSaysCloud) mode = 'cloud';
        rulesOnly = preview?.decision.where === 'rules_only';
      }
      const ai = rulesOnly
        ? ({ ok: false, reason: 'rules only' } as const)
        : await detectContext(text, mode);
      const aiFindings = ai.ok
        ? verifyAiCandidates(
            text,
            ai.candidates,
            rules,
            undefined,
            ai.source === 'in_cloud' ? 'cloud_ai' : 'on_device_ai',
          )
        : [];
      // 2. Mask locally.
      const masked = applyReplacements(
        text,
        planReplacements([...rules, ...aiFindings], new PlaceholderVault()),
      );
      setResult({
        masked,
        note: ai.ok ? undefined : 'AI check is off, so only rules were used.',
      });
      // 3. Only the masked text may go to the hybrid model.
      // Hybrid: when the smart switch says the device is busy, the rewrite goes cloud-first too
      // (Nano in this side panel is outside the watchdog's reach).
      const route =
        aiMode === 'cloud'
          ? 'cloud_only'
          : preferCloud || switchSaysCloud
            ? 'cloud_first'
            : 'device_first';
      const res = await safeRewrite(masked, route);
      setResult({
        masked,
        rewrite: res.text,
        source: res.source,
        note: ai.ok ? undefined : 'Rules only.',
      });
    } catch (e) {
      setResult((r) => ({ masked: r?.masked ?? '', note: errorMessage(e) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Safe rewrite">
      <label htmlFor="rewrite-input" className="text-xs text-slate-600">
        Paste a prompt. It is masked on this device first; only the masked text can reach the cloud.
      </label>
      <textarea
        id="rewrite-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        className="mt-2 w-full resize-y rounded-lg border border-slate-300 p-2 text-sm focus:border-slate-500 focus:outline-none"
        placeholder="My PAN is ABCPE1234F, please draft a letter to my bank…"
      />
      <fieldset
        disabled={aiMode === 'cloud'}
        className="mt-2 flex gap-4 text-xs text-slate-700 disabled:opacity-50"
      >
        <legend className="sr-only">Where to run the rewrite</legend>
        <label className="flex items-center gap-1">
          <input type="radio" checked={!preferCloud} onChange={() => setPreferCloud(false)} />
          On-device first
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" checked={preferCloud} onChange={() => setPreferCloud(true)} />
          Cloud first (Gemini Flash-Lite)
        </label>
      </fieldset>
      {aiMode === 'cloud' && (
        <p className="mt-1 text-xs text-slate-500">
          Cloud mode: the rewrite runs in the cloud only.
        </p>
      )}
      <button
        type="button"
        disabled={busy || text.trim() === ''}
        onClick={() => void run()}
        className="mt-2 w-full rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
      >
        {busy ? 'Working…' : 'Mask & rewrite'}
      </button>
      {result && (
        <div className="mt-3 space-y-2 text-sm">
          <Output label="Masked (what AI sees)" text={result.masked} />
          {result.rewrite && (
            <Output
              label={`Rewrite · ${result.source === 'on_device' ? 'on-device' : 'cloud, masked text only'}`}
              text={result.rewrite}
            />
          )}
          {result.note && <p className="text-xs text-slate-500">{result.note}</p>}
        </div>
      )}
    </Card>
  );
}

function Output({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <button
          type="button"
          onClick={() => void navigator.clipboard.writeText(text)}
          className="text-xs text-blue-700 hover:underline"
        >
          Copy
        </button>
      </div>
      <p className="mt-1 whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-sm">{text}</p>
    </div>
  );
}
