import { afterEach, describe, expect, it, vi } from 'vitest';
import { initCast, loadCastSender, startCastSession } from './sender';
import { CAST_APP_ID } from './snapshot';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function installSender(session: CastSessionLike | null) {
  const context = {
    getCurrentSession: () => session,
    requestSession: vi.fn(async () => {}),
    setOptions: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } satisfies CastContextLike;
  const framework: CastFrameworkLike = {
    CastContextEventType: { SESSION_STATE_CHANGED: 'sessionstatechanged' },
    CastContext: { getInstance: () => context },
  };
  vi.stubGlobal('window', { cast: { framework } });
  return context;
}

describe('Casting the scoreboard', () => {
  it('times out when the sender never reports readiness and allows a later retry', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', {});
    const request = loadCastSender();
    expect(loadCastSender()).toBe(request);
    vi.advanceTimersByTime(10_000);
    await expect(request).rejects.toThrow('Casting is unavailable');
    expect(window.__ohHeckOnCastReady).toBeUndefined();

    const retry = loadCastSender();
    window.__ohHeckOnCastReady?.(false);
    await expect(retry).rejects.toThrow('Casting is unavailable');
    expect(window.__ohHeckOnCastReady).toBeUndefined();
  });

  it('fails immediately when the sender script could not be loaded', async () => {
    vi.stubGlobal('window', { __ohHeckCastAvailable: false });
    await expect(startCastSession()).rejects.toThrow('Casting is unavailable');
    expect(window.__ohHeckOnCastReady).toBeUndefined();
  });

  it('reuses the active TV and configures the receiver once', async () => {
    const active = { sendMessage: vi.fn(), endSession: vi.fn() };
    const context = installSender(active);
    await initCast();
    await expect(startCastSession()).resolves.toBe(active);
    expect(context.setOptions).toHaveBeenCalledTimes(1);
    expect(context.setOptions).toHaveBeenCalledWith(expect.objectContaining({
      receiverApplicationId: CAST_APP_ID,
    }));
    expect(context.requestSession).not.toHaveBeenCalled();
  });

  it('reports a failed connection when the picker closes without an active TV', async () => {
    const context = installSender(null);
    await expect(startCastSession()).rejects.toThrow('Could not connect to a TV');
    expect(context.requestSession).toHaveBeenCalledTimes(1);
  });
});
