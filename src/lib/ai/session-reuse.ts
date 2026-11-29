/**
 * Faster Gemini Nano checks through Firebase AI Logic.
 *
 * Firebase's on-device adapter calls `LanguageModel.create()` for every
 * request, so Nano re-reads the whole system prompt each time. The Prompt API
 * lets a session be cloned with its system prompt already processed. This
 * wraps `LanguageModel` (before Firebase captures it) so that `create()` with
 * the same options returns a clone of one cached base session.
 *
 * Firebase still makes every call; only session setup gets cheaper. If a clone
 * fails (e.g. Chrome unloaded the model), a fresh session is created.
 */
export function installSessionReuse(): void {
  const original = (globalThis as { LanguageModel?: typeof LanguageModel }).LanguageModel;
  if (!original || (original as { __dpgReuse?: boolean }).__dpgReuse) return;

  const bases = new Map<string, Promise<LanguageModel>>();

  const create = async (options?: LanguageModelCreateOptions): Promise<LanguageModel> => {
    // Downloads (monitor) and cancellable calls (signal) go straight through.
    if (!options || options.monitor || options.signal) return original.create(options);
    const key = JSON.stringify(options);
    const base: Promise<LanguageModel> = bases.get(key) ?? original.create(options);
    if (!bases.has(key)) {
      bases.set(key, base);
      base.catch(() => bases.delete(key));
    }
    try {
      return await (await base).clone();
    } catch {
      bases.delete(key);
      return original.create(options);
    }
  };

  const wrapped = {
    __dpgReuse: true,
    create,
    availability: (o?: LanguageModelCreateCoreOptions) => original.availability(o),
    params: () => original.params(),
  };
  Object.defineProperty(globalThis, 'LanguageModel', {
    value: wrapped,
    configurable: true,
    writable: true,
  });
}
