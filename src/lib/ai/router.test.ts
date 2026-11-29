import { describe, expect, it } from 'vitest';
import {
  CALM,
  cpuBusyPct,
  type DeviceLoad,
  decideRoute,
  type Pressure,
  pressureStep,
  RESUME_HOLD_MS,
  type RouteInput,
} from './router';

const calm: DeviceLoad = { cpuPct: 20, freeMemGb: 8, totalMemGb: 16, online: true };
const base: RouteInput = { nano: 'ready', nanoLoaded: false, load: calm };

describe('decideRoute', () => {
  it('offline: on-device, but rules only when memory is under pressure and Nano is not loaded', () => {
    const offline = { ...calm, online: false };
    expect(decideRoute({ ...base, load: offline }).where).toBe('on_device');
    expect(decideRoute({ ...base, load: { ...offline, freeMemGb: 0.8 } }).where).toBe('rules_only');
    expect(
      decideRoute({ ...base, nanoLoaded: true, load: { ...offline, freeMemGb: 0.8 } }).where,
    ).toBe('on_device');
  });

  it('uses Remote Config limits when given', () => {
    const limits = { cpuBusyPct: 50, loadFreeGb: 2, giveWayFreeGb: 0.5, longTextChunks: 8 };
    expect(decideRoute({ ...base, limits, load: { ...calm, cpuPct: 60 } }).where).toBe('in_cloud');
    expect(decideRoute({ ...base, limits, load: { ...calm, freeMemGb: 3 } }).where).toBe(
      'on_device',
    );
    expect(decideRoute({ ...base, limits, chunks: 4 }).where).toBe('on_device');
  });

  it('sends long texts (3+ chunks) to the cloud', () => {
    expect(decideRoute({ ...base, chunks: 3 })).toMatchObject({ where: 'in_cloud' });
    expect(decideRoute({ ...base, nanoLoaded: true, chunks: 2 }).where).toBe('on_device');
  });

  it('uses the cloud when the model is not downloaded or downloading', () => {
    expect(decideRoute({ ...base, nano: 'needs-download' })).toMatchObject({ where: 'in_cloud' });
    expect(decideRoute({ ...base, nano: 'downloading' }).reason).toMatch(/downloading/);
    expect(decideRoute({ ...base, nano: 'unavailable' }).where).toBe('in_cloud');
  });

  it('runs on-device when the device has room', () => {
    expect(decideRoute(base)).toMatchObject({ where: 'on_device' });
  });

  it('moves to the cloud when the CPU is busy (80%+), even if the model is loaded', () => {
    const d = decideRoute({ ...base, nanoLoaded: true, load: { ...calm, cpuPct: 92 } });
    expect(d).toEqual({ where: 'in_cloud', reason: 'CPU busy (92%)' });
    expect(decideRoute({ ...base, load: { ...calm, cpuPct: 79 } }).where).toBe('on_device');
  });

  it('loads the model only with 4 GB free', () => {
    const d = decideRoute({ ...base, load: { ...calm, freeMemGb: 3.4 } });
    expect(d.where).toBe('in_cloud');
    expect(d.reason).toMatch(/needs 4 GB/);
    expect(decideRoute({ ...base, load: { ...calm, freeMemGb: 4 } }).where).toBe('on_device');
  });

  it('keeps a loaded model until memory pressure (1 GB free)', () => {
    const tight = { ...calm, freeMemGb: 2 };
    expect(decideRoute({ ...base, load: tight, nanoLoaded: true }).where).toBe('on_device');
    const pressure = { ...calm, freeMemGb: 0.9 };
    expect(decideRoute({ ...base, load: pressure, nanoLoaded: true })).toEqual({
      where: 'in_cloud',
      reason: 'memory pressure (0.9 GB free)',
    });
  });

  it('stays on-device when offline, even if busy', () => {
    const d = decideRoute({ ...base, load: { ...calm, online: false, cpuPct: 99 } });
    expect(d).toEqual({ where: 'on_device', reason: 'offline' });
  });
});

describe('cpuBusyPct', () => {
  it('computes busy share across cores', () => {
    const before = [{ usage: { idle: 100, total: 200 } }, { usage: { idle: 100, total: 200 } }];
    const after = [{ usage: { idle: 150, total: 300 } }, { usage: { idle: 110, total: 300 } }];
    // idle 60 of 200 → 70% busy
    expect(cpuBusyPct(before, after)).toBeCloseTo(70);
  });
});

describe('decideRoute while yielded', () => {
  it('stays in the cloud while backed off, even when calm', () => {
    const d = decideRoute({ ...base, yielded: { reason: 'CPU 90% busy' } });
    expect(d).toEqual({ where: 'in_cloud', reason: 'gave way to your apps (CPU 90% busy)' });
  });
});

describe('pressureStep (watchdog)', () => {
  const pressure: DeviceLoad = { ...calm, freeMemGb: 0.8 };
  const busyCpu: DeviceLoad = { ...calm, cpuPct: 90 };
  const quiet: DeviceLoad = { ...calm, cpuPct: 10, freeMemGb: 6 };

  it('frees Nano at once at memory pressure (≤ 1 GB free)', () => {
    const { next, overloaded } = pressureStep(CALM, pressure, 1);
    expect(overloaded).toBe(true);
    expect(next.yielded?.reason).toBe('memory pressure, 0.8 GB free');
  });

  it('needs two busy CPU samples in a row, and ignores a repeated sample', () => {
    const one = pressureStep(CALM, busyCpu, 1);
    expect(one.overloaded).toBe(false);
    expect(pressureStep(one.next, busyCpu, 1).overloaded).toBe(false); // same sample
    expect(pressureStep(one.next, busyCpu, 2).overloaded).toBe(true);
    expect(pressureStep(pressureStep(one.next, quiet, 2).next, busyCpu, 3).overloaded).toBe(false);
  });

  it('comes back only after a calm minute: 4 GB free and CPU under 50%', () => {
    let p: Pressure = pressureStep(CALM, pressure, 0).next;
    // 3 GB free: no pressure, but no room to reload → still backed off.
    p = pressureStep(p, { ...calm, freeMemGb: 3 }, 1000).next;
    expect(p.yielded?.calmSince).toBeUndefined();
    p = pressureStep(p, quiet, 2000).next;
    expect(p.yielded?.calmSince).toBe(2000);
    p = pressureStep(p, quiet, 2000 + RESUME_HOLD_MS - 1).next;
    expect(p.yielded).toBeDefined();
    p = pressureStep(p, quiet, 2000 + RESUME_HOLD_MS).next;
    expect(p.yielded).toBeUndefined();
  });

  it('restarts the calm clock if CPU rises above 50%', () => {
    let p: Pressure = pressureStep(CALM, pressure, 0).next;
    p = pressureStep(p, quiet, 1000).next;
    p = pressureStep(p, { ...quiet, cpuPct: 60 }, 2000).next;
    expect(p.yielded?.calmSince).toBeUndefined();
  });
});
