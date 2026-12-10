import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasUnfinishedWork, withUpdateProtection } from '../../apps/web/src/lib/updateProtection';

const workerSource = readFileSync(new URL('../../apps/web/public/update-gate.js', import.meta.url), 'utf8');

function mockWorker(windows: Array<{ url: string; id: string }>) {
  let handleMessage: (event: unknown) => void = () => {};
  const skipWaiting = vi.fn().mockResolvedValue(undefined);
  runInNewContext(workerSource, {
    self: {
      registration: { scope: 'https://app.example/' },
      clients: { matchAll: vi.fn().mockResolvedValue(windows) },
      addEventListener: (_type: string, listener: typeof handleMessage) => { handleMessage = listener; },
      skipWaiting,
    },
  });

  return {
    skipWaiting,
    message: async (type: string, sourceId: string) => {
      const reply = vi.fn();
      let done: Promise<void> | undefined;
      handleMessage({
        data: { type },
        ports: [{ postMessage: reply }],
        source: { id: sourceId },
        waitUntil: (promise: Promise<void>) => { done = promise; },
      });
      await done;
      return reply.mock.calls[0]?.[0];
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('PWA update protection', () => {
  it('keeps a rejected action protected until its promise settles', async () => {
    vi.stubGlobal('document', { querySelector: () => null, querySelectorAll: () => [] });
    let fail!: (error: Error) => void;
    const action = withUpdateProtection(() => new Promise<void>((_resolve, reject) => { fail = reject; }));
    const running = action();
    expect(hasUnfinishedWork()).toBe(true);
    fail(new Error('Write rejected'));
    await expect(running).rejects.toThrow('Write rejected');
    expect(hasUnfinishedWork()).toBe(false);
  });

  it('recognizes an entered login field without treating the default phone prefix as a draft', () => {
    const phone = { value: '+91', dataset: { updateEmpty: '+91' } };
    vi.stubGlobal('document', { querySelector: () => null, querySelectorAll: () => [phone] });
    expect(hasUnfinishedWork()).toBe(false);
    phone.value = '+919876543210';
    expect(hasUnfinishedWork()).toBe(true);
  });

  it('blocks activation from a different tab or when another app tab is open', async () => {
    const requesting = { url: 'https://app.example/', id: 'requesting' };
    const multiple = mockWorker([requesting, { ...requesting, id: 'second' }]);
    expect(await multiple.message('APPLY_UPDATE', 'requesting')).toBe(false);
    expect(multiple.skipWaiting).not.toHaveBeenCalled();

    const single = mockWorker([requesting]);
    expect(await single.message('APPLY_UPDATE', 'unknown')).toBe(false);
    expect(single.skipWaiting).not.toHaveBeenCalled();
    expect(await single.message('CHECK_UPDATE', 'requesting')).toBe(true);
    expect(single.skipWaiting).not.toHaveBeenCalled();
    expect(await single.message('APPLY_UPDATE', 'requesting')).toBe(true);
    expect(single.skipWaiting).toHaveBeenCalledOnce();
  });
});
