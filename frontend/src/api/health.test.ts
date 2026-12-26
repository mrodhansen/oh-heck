import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getApiStatus,
  isHealthOkBody,
  isHoldingPage,
  noteApiReady,
  onApiStatusChange,
  probeHealth,
  resetApiStatusForTests,
  startApiStatusWatcher,
  type ApiStatus,
} from './health';

afterEach(() => {
  resetApiStatusForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Connection status', () => {
  function watch(online: boolean) {
    vi.useFakeTimers();
    const device = { onLine: online };
    const events = new EventTarget();
    const fetch = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('navigator', device);
    vi.stubGlobal('window', events);
    vi.stubGlobal('fetch', fetch);
    const statuses: ApiStatus[] = [];
    onApiStatusChange((status) => statuses.push(status));
    startApiStatusWatcher();
    return { device, events, fetch, statuses };
  }

  it('ignores cached successes offline and reconnects after a reload even if no online event fires', async () => {
    const { device, fetch, statuses } = watch(false);
    noteApiReady();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(getApiStatus()).toBe('offline');
    expect(fetch).not.toHaveBeenCalled();

    device.onLine = true;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(statuses).toEqual(['offline', 'waking', 'ready']);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('ignores an old health check after disconnection and responds immediately to an online event', async () => {
    const { device, events, fetch, statuses } = watch(true);
    device.onLine = false;
    events.dispatchEvent(new Event('offline'));
    await vi.advanceTimersByTimeAsync(0);
    expect(getApiStatus()).toBe('offline');
    device.onLine = true;
    events.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(statuses).toEqual(['waking', 'offline', 'waking', 'ready']);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('isHoldingPage', () => {
  it('detects Sablier HTML and rejects JSON', () => {
    expect(isHoldingPage('text/html; charset=utf-8', '<html>wait</html>')).toBe(
      true,
    );
    expect(
      isHoldingPage('text/plain', '<!DOCTYPE html><title>oh-heck</title>'),
    ).toBe(true);
    expect(isHoldingPage('application/json', '{"ok":true}')).toBe(false);
  });
});

describe('isHealthOkBody', () => {
  it('requires ok: true', () => {
    expect(isHealthOkBody({ ok: true })).toBe(true);
    expect(isHealthOkBody({ ok: false })).toBe(false);
    expect(isHealthOkBody(null)).toBe(false);
    expect(isHealthOkBody('ok')).toBe(false);
  });
});

describe('probeHealth', () => {
  it('returns offline when the device has no network', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    await expect(probeHealth()).resolves.toBe('offline');
  });

  it('returns ready on JSON {ok:true}', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    await expect(probeHealth()).resolves.toBe('ready');
  });

  it('returns waking on Sablier HTML 200', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<!DOCTYPE html><html><body>starting</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      ),
    );
    await expect(probeHealth()).resolves.toBe('waking');
  });

  it('returns waking on 502 while the container starts', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('bad gateway', { status: 502 })),
    );
    await expect(probeHealth()).resolves.toBe('waking');
  });
});
