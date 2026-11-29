import { AiSetup } from './components/AiSetup';
import { Detectors } from './components/Detectors';
import { Ledger, RecentEvents } from './components/Ledger';
import { SafeRewrite } from './components/SafeRewrite';
import { Sites } from './components/Sites';

export function App() {
  return (
    <main className="mx-auto max-w-md space-y-3 p-3">
      <header className="flex items-center gap-2 px-1 pt-1">
        <img src="/icon/48.png" alt="" className="h-6 w-6" />
        <div>
          <h1 className="text-base font-semibold">Data Privacy Guard</h1>
          <p className="text-xs text-slate-500">
            Detects on your device. Raw data never goes to the cloud.
          </p>
        </div>
      </header>
      <AiSetup />
      <Ledger />
      <RecentEvents />
      <Sites />
      <Detectors />
      <SafeRewrite />
    </main>
  );
}
