import { type ReactNode, useMemo, useRef, useState } from 'react';
import { previewValue } from '@/core/masking';
import { findingLabel } from '@/core/types';
import { SetupCheck } from './SetupCheck';
import { expectedOutput, SAMPLES, type Sample } from './samples';

interface Turn {
  id: number;
  text: string;
}

export function TryIt() {
  const box = useRef<HTMLDivElement>(null);
  const [turns, setTurns] = useState<Turn[]>([]);

  const applySample = (text: string) => {
    const el = box.current;
    if (!el) return;
    el.focus();
    // Select everything and type over it, so the editor and the guard see real input.
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    document.execCommand('insertText', false, text);
  };

  const send = () => {
    const el = box.current;
    // biome-ignore lint/performance/useDomNodeTextContent: innerText keeps the line breaks the user typed
    const text = el?.innerText.trim();
    if (!el || !text) return;
    setTurns((t) => [...t, { id: Date.now(), text }]);
    el.innerHTML = '';
  };

  return (
    <main className="mx-auto grid max-w-5xl gap-6 p-6 md:grid-cols-[1fr_300px]">
      <section className="space-y-4">
        <header className="flex items-center gap-3">
          <img src="/icon/48.png" alt="" className="h-9 w-9" />
          <div>
            <h1 className="text-xl font-semibold">Try Data Privacy Guard</h1>
            <p className="text-sm text-slate-600">
              A practice chat. Nothing here is sent anywhere — the “AI” below just repeats what it
              receives.
            </p>
          </div>
        </header>

        <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="max-h-80 min-h-40 space-y-3 overflow-y-auto p-4">
            {turns.length === 0 && (
              <p className="text-sm text-slate-400">
                Pick a sample below or type your own message.
              </p>
            )}
            {turns.map((t) => (
              <div key={t.id} className="space-y-2">
                <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900 px-3 py-2 text-sm text-white">
                  {t.text}
                </p>
                <p
                  data-demo-reply
                  className="w-fit max-w-[85%] rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2 text-sm"
                >
                  Practice AI got your message and repeats it: “{t.text}”
                  {/\[[A-Z][A-Z0-9_]*_\d+\]/.test(t.text) && (
                    <span className="mt-1 block text-xs text-slate-500">
                      Green = put back on your screen only. The AI got the placeholders above. Hover
                      a green value to see.
                    </span>
                  )}
                </p>
              </div>
            ))}
          </div>
          <div className="border-t border-slate-100 p-3">
            <div className="mb-2 flex flex-wrap gap-2">
              {SAMPLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => applySample(s.text)}
                  className="rounded-full border border-slate-200 px-3 py-1 text-xs hover:bg-slate-50"
                  title={s.hint}
                >
                  {s.title}
                </button>
              ))}
            </div>
            <div className="flex items-end gap-2">
              {/* biome-ignore lint/a11y/useSemanticElements: contenteditable, not <textarea>: underlines need real text nodes */}
              <div
                ref={box}
                role="textbox"
                contentEditable
                suppressContentEditableWarning
                aria-label="Message"
                aria-multiline="true"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                className="min-h-16 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
              />
              <button
                type="button"
                aria-label="Send"
                onClick={send}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                Send
              </button>
            </div>
          </div>
        </div>
      </section>

      <aside className="space-y-3 text-sm">
        <SetupCheck />
        <Step n={1} title="Type or pick a sample">
          <span className="text-rose-700">Red</span> underline = rule (IDs, cards, keys).{' '}
          <span className="text-amber-700">Amber</span> = AI check (addresses, health, odd numbers).
        </Step>
        <Step n={2} title="Click the badge → Mask all">
          Values become placeholders like <code>[PAN_1]</code>. If the AI check ran in the cloud,
          open <em>What the cloud saw</em>: a decoy with random digits and made-up words.
        </Step>
        <Step n={3} title="Send">
          The AI only gets placeholders. Its reply shows your real values in green — on your screen
          only.
        </Step>
        <Step n={4} title="Open the side panel">
          Click the toolbar icon to pick where the AI check runs (on-device, hybrid, cloud) and see
          the privacy ledger.
        </Step>
        <p className="px-1 text-xs text-slate-500">
          Works the same on ChatGPT, Gemini, Claude, Perplexity, Copilot and DeepSeek.
        </p>
      </aside>

      <section className="space-y-3 md:col-span-2">
        <div>
          <h2 className="text-base font-semibold">Sample inputs and expected output</h2>
          <p className="text-sm text-slate-600">
            Fake data. <span className="text-rose-700">Rule</span> items are caught on every
            install. <span className="text-amber-700">AI check</span> items need Gemini Nano (or the
            cloud, on a decoy); the AI's own labels may differ a little.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {SAMPLES.map((s) => (
            <SampleCard key={s.id} sample={s} onTry={() => applySample(s.text)} />
          ))}
        </div>
      </section>
    </main>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <h2 className="mb-1 flex items-center gap-2 font-semibold">
        <span className="grid h-5 w-5 place-items-center rounded-full bg-emerald-600 text-xs text-white">
          {n}
        </span>
        {title}
      </h2>
      <p className="text-slate-600">{children}</p>
    </div>
  );
}

function SampleCard({ sample, onTry }: { sample: Sample; onTry: () => void }) {
  const { findings, masked } = useMemo(() => expectedOutput(sample), [sample]);
  return (
    <article className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-sm">
      <header className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">
          {sample.title} <span className="font-normal text-slate-500">· {sample.hint}</span>
        </h3>
        <button
          type="button"
          onClick={() => {
            onTry();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="shrink-0 rounded-md border border-slate-200 px-2 py-0.5 text-xs hover:bg-slate-50"
        >
          Try it
        </button>
      </header>
      <Labelled title="You type">
        <p className="break-words font-mono text-xs text-slate-700">{sample.text}</p>
      </Labelled>
      <Labelled title={`Caught (${findings.length})`}>
        <ul className="flex flex-wrap gap-1">
          {findings.map((f) => (
            <li
              key={`${f.start}-${f.type}`}
              className={`rounded-full px-2 py-0.5 text-xs ${
                f.source === 'rule' ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-800'
              }`}
              title={f.source === 'rule' ? 'Rule' : 'AI check'}
            >
              {findingLabel(f)}{' '}
              <span className="font-mono opacity-70">{previewValue(f.value)}</span>
            </li>
          ))}
        </ul>
      </Labelled>
      <Labelled title="The chatbot gets">
        <p className="break-words rounded-md bg-emerald-50 px-2 py-1 font-mono text-xs text-emerald-900">
          {masked}
        </p>
      </Labelled>
    </article>
  );
}

function Labelled({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-0.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">
        {title}
      </div>
      {children}
    </div>
  );
}
