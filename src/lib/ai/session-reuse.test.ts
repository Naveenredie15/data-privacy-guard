import { afterEach, describe, expect, it, vi } from 'vitest';
import { installSessionReuse } from './session-reuse';

describe('installSessionReuse', () => {
  const saved = (globalThis as { LanguageModel?: unknown }).LanguageModel;
  afterEach(() => {
    (globalThis as { LanguageModel?: unknown }).LanguageModel = saved;
  });

  it('creates one base session per options and hands out clones', async () => {
    const clone = vi.fn(async () => ({ id: 'clone' }));
    const create = vi.fn(async () => ({ clone }));
    (globalThis as { LanguageModel?: unknown }).LanguageModel = {
      create,
      availability: vi.fn(async () => 'available'),
      params: vi.fn(),
    };
    installSessionReuse();
    const LM = (globalThis as unknown as { LanguageModel: typeof LanguageModel }).LanguageModel;
    const opts = { temperature: 0.5 } as LanguageModelCreateOptions;
    await LM.create(opts);
    await LM.create(opts);
    expect(create).toHaveBeenCalledTimes(1);
    expect(clone).toHaveBeenCalledTimes(2);
    expect(await LM.availability()).toBe('available');
  });

  it('falls back to a fresh session when cloning fails', async () => {
    const create = vi.fn(async () => ({
      clone: async () => {
        throw new Error('model unloaded');
      },
    }));
    (globalThis as { LanguageModel?: unknown }).LanguageModel = {
      create,
      availability: vi.fn(),
      params: vi.fn(),
    };
    installSessionReuse();
    const LM = (globalThis as unknown as { LanguageModel: typeof LanguageModel }).LanguageModel;
    await LM.create({ temperature: 1 } as LanguageModelCreateOptions);
    expect(create).toHaveBeenCalledTimes(2);
  });
});
