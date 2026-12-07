import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPwaUpdater,
  type ServiceWorkerContainerLike,
  type ServiceWorkerLike,
  type ServiceWorkerRegistrationLike,
} from './update';

class FakeWorker implements ServiceWorkerLike {
  state: ServiceWorkerState;
  messages: unknown[] = [];
  private listeners = new Set<() => void>();

  constructor(initialState: ServiceWorkerState = 'installing') {
    this.state = initialState;
  }

  postMessage(message: unknown): void {
    this.messages.push(message);
  }

  addEventListener(_type: 'statechange', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'statechange', listener: () => void): void {
    this.listeners.delete(listener);
  }

  setState(next: ServiceWorkerState): void {
    this.state = next;
    for (const fn of [...this.listeners]) fn();
  }
}

class FakeRegistration implements ServiceWorkerRegistrationLike {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  active: FakeWorker | null = null;
  updateCalls = 0;
  updateImpl: () => Promise<void> = async () => {};
  private listeners = new Set<() => void>();

  async update(): Promise<void> {
    this.updateCalls += 1;
    await this.updateImpl();
  }

  addEventListener(_type: 'updatefound', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'updatefound', listener: () => void): void {
    this.listeners.delete(listener);
  }

  emitUpdateFound(): void {
    for (const fn of [...this.listeners]) fn();
  }
}

class FakeContainer implements ServiceWorkerContainerLike {
  controller: FakeWorker | null;
  registration: FakeRegistration;
  registerCalls: Array<{ url: string; options?: RegistrationOptions }> = [];
  private listeners = new Set<() => void>();

  constructor(opts?: {
    controller?: FakeWorker | null;
    registration?: FakeRegistration;
  }) {
    this.controller = opts?.controller ?? null;
    this.registration = opts?.registration ?? new FakeRegistration();
  }

  async register(
    scriptURL: string,
    options?: RegistrationOptions,
  ): Promise<ServiceWorkerRegistrationLike> {
    this.registerCalls.push({ url: scriptURL, options });
    return this.registration;
  }

  addEventListener(_type: 'controllerchange', listener: () => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'controllerchange', listener: () => void): void {
    this.listeners.delete(listener);
  }

  emitControllerChange(nextController: FakeWorker | null): void {
    this.controller = nextController;
    for (const fn of [...this.listeners]) fn();
  }
}

function makeHarness(opts?: {
  controller?: FakeWorker | null;
  registration?: FakeRegistration;
  online?: boolean;
  visible?: boolean;
  enabled?: boolean;
  autoCheckCooldownMs?: number;
  applyTimeoutMs?: number;
  installWaitTimeoutMs?: number;
}) {
  const container = new FakeContainer({
    controller: opts?.controller ?? null,
    registration: opts?.registration,
  });
  let online = opts?.online ?? true;
  let visible = opts?.visible ?? true;
  let now = 100_000;
  const reload = vi.fn();
  const windowListeners: Record<
    'focus' | 'online' | 'pageshow',
    Set<() => void>
  > = {
    focus: new Set(),
    online: new Set(),
    pageshow: new Set(),
  };
  const visibilityListeners = new Set<() => void>();

  const updater = createPwaUpdater({
    serviceWorker: container,
    swUrl: '/sw.js',
    scope: '/',
    enabled: opts?.enabled ?? true,
    isOnline: () => online,
    isVisible: () => visible,
    reload,
    now: () => now,
    addWindowListener: (type, listener) => {
      windowListeners[type].add(listener);
      return () => windowListeners[type].delete(listener);
    },
    addVisibilityListener: (listener) => {
      visibilityListeners.add(listener);
      return () => visibilityListeners.delete(listener);
    },
    autoCheckCooldownMs: opts?.autoCheckCooldownMs ?? 30_000,
    periodicCheckMs: 60_000,
    applyTimeoutMs: opts?.applyTimeoutMs ?? 3_000,
    installWaitTimeoutMs: opts?.installWaitTimeoutMs ?? 5_000,
  });

  return {
    container,
    registration: container.registration,
    updater,
    reload,
    setOnline: (v: boolean) => {
      online = v;
    },
    setVisible: (v: boolean) => {
      visible = v;
    },
    advanceNow: (ms: number) => {
      now += ms;
    },
    emitWindow: (type: 'focus' | 'online' | 'pageshow') => {
      for (const fn of [...windowListeners[type]]) fn();
    },
    emitVisibilityChange: () => {
      for (const fn of [...visibilityListeners]) fn();
    },
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('createPwaUpdater', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('registers sw.js with updateViaCache none and does not prompt on first install', async () => {
    const h = makeHarness({ controller: null });
    h.updater.start();
    await flushMicrotasks();

    expect(h.container.registerCalls).toEqual([
      { url: '/sw.js', options: { scope: '/', updateViaCache: 'none' } },
    ]);

    const firstWorker = new FakeWorker('installing');
    h.registration.installing = firstWorker;
    h.registration.emitUpdateFound();
    firstWorker.setState('installed');
    firstWorker.setState('activated');
    h.container.emitControllerChange(firstWorker);

    expect(h.updater.getState()).toEqual({
      status: 'idle',
      dismissed: false,
      error: null,
    });
    expect(h.reload).not.toHaveBeenCalled();

    h.updater.stop();
  });

  it('immediately marks an update available when a waiting worker already exists', async () => {
    const active = new FakeWorker('activated');
    const waiting = new FakeWorker('installed');
    const reg = new FakeRegistration();
    reg.active = active;
    reg.waiting = waiting;

    const h = makeHarness({ controller: active, registration: reg });
    h.updater.start();
    await flushMicrotasks();

    expect(h.updater.getState()).toEqual({
      status: 'available',
      dismissed: false,
      error: null,
    });

    h.updater.stop();
  });

  it('sends SKIP_WAITING and reloads once when controllerchange fires', async () => {
    const active = new FakeWorker('activated');
    const waiting = new FakeWorker('installed');
    const reg = new FakeRegistration();
    reg.active = active;
    reg.waiting = waiting;

    const h = makeHarness({ controller: active, registration: reg });
    h.updater.start();
    await flushMicrotasks();

    h.updater.applyUpdate();
    expect(h.updater.getState().status).toBe('updating');
    expect(waiting.messages).toEqual([{ type: 'SKIP_WAITING' }]);

    h.container.emitControllerChange(waiting);
    h.container.emitControllerChange(waiting);

    expect(h.reload).toHaveBeenCalledTimes(1);
    h.updater.stop();
  });

  it('recovers with an explicit error if the waiting worker never activates', async () => {
    vi.useFakeTimers();
    const active = new FakeWorker('activated');
    const waiting = new FakeWorker('installed');
    const reg = new FakeRegistration();
    reg.active = active;
    reg.waiting = waiting;

    const h = makeHarness({
      controller: active,
      registration: reg,
      applyTimeoutMs: 2_000,
    });
    h.updater.start();
    await flushMicrotasks();

    h.updater.applyUpdate();
    expect(h.updater.getState().status).toBe('updating');

    vi.advanceTimersByTime(2_000);
    expect(h.reload).not.toHaveBeenCalled();
    expect(h.updater.getState().status).toBe('available');
    expect(h.updater.getState().error).toBeTruthy();

    h.updater.stop();
  });

  it('reloads on timeout if waiting worker already cleared (iOS controllerchange quirk)', async () => {
    vi.useFakeTimers();
    const active = new FakeWorker('activated');
    const waiting = new FakeWorker('installed');
    const reg = new FakeRegistration();
    reg.active = active;
    reg.waiting = waiting;

    const h = makeHarness({
      controller: active,
      registration: reg,
      applyTimeoutMs: 2_000,
    });
    h.updater.start();
    await flushMicrotasks();

    h.updater.applyUpdate();
    reg.waiting = null;
    vi.advanceTimersByTime(2_000);

    expect(h.reload).toHaveBeenCalledTimes(1);
    h.updater.stop();
  });

  it('checks for updates on visibilitychange with cooldown and prompts when a new worker installs', async () => {
    const active = new FakeWorker('activated');
    const h = makeHarness({ controller: active, autoCheckCooldownMs: 30_000 });
    h.updater.start();
    await flushMicrotasks();

    h.emitVisibilityChange();
    await flushMicrotasks();
    expect(h.registration.updateCalls).toBe(1);

    // Within cooldown: focus + pageshow do not spam update()
    h.emitWindow('focus');
    h.emitWindow('pageshow');
    await flushMicrotasks();
    expect(h.registration.updateCalls).toBe(1);

    // After cooldown: triggers again and picks up newly installed SW
    h.advanceNow(31_000);
    const nextWorker = new FakeWorker('installing');
    h.registration.updateImpl = async () => {
      h.registration.installing = nextWorker;
      h.registration.emitUpdateFound();
    };
    h.emitVisibilityChange();
    await flushMicrotasks();
    expect(h.registration.updateCalls).toBe(2);

    h.registration.installing = null;
    h.registration.waiting = nextWorker;
    nextWorker.setState('installed');

    expect(h.updater.getState()).toEqual({
      status: 'available',
      dismissed: false,
      error: null,
    });

    // Dismissing hides that version, but a newer worker re-shows the banner
    h.updater.dismiss();
    expect(h.updater.getState().dismissed).toBe(true);

    const newerWorker = new FakeWorker('installing');
    h.registration.installing = newerWorker;
    h.registration.emitUpdateFound();
    h.registration.installing = null;
    h.registration.waiting = newerWorker;
    newerWorker.setState('installed');
    expect(h.updater.getState().dismissed).toBe(false);

    h.updater.stop();
  });

  it('prompts instead of silent reload when another tab triggers controllerchange', async () => {
    const active = new FakeWorker('activated');
    const next = new FakeWorker('activated');
    const h = makeHarness({ controller: active });
    h.updater.start();
    await flushMicrotasks();

    h.container.emitControllerChange(next);
    expect(h.reload).not.toHaveBeenCalled();
    expect(h.updater.getState()).toEqual({
      status: 'available',
      dismissed: false,
      error: null,
    });

    h.updater.applyUpdate();
    expect(h.reload).toHaveBeenCalledTimes(1);
    h.updater.stop();
  });

  it('manual check waits for an installing worker and reports offline/network errors explicitly', async () => {
    const active = new FakeWorker('activated');
    const h = makeHarness({ controller: active, online: false });
    h.updater.start();
    await flushMicrotasks();

    const offlineRes = await h.updater.checkForUpdate({ force: true });
    expect(offlineRes.ok).toBe(false);
    if (!offlineRes.ok) expect(offlineRes.reason).toBe('offline');

    h.setOnline(true);
    h.registration.updateImpl = async () => {
      throw new Error('network down');
    };
    const errRes = await h.updater.checkForUpdate({ force: true });
    expect(errRes.ok).toBe(false);
    if (!errRes.ok) expect(errRes.reason).toBe('failed');

    const installing = new FakeWorker('installing');
    h.registration.updateImpl = async () => {
      h.registration.installing = installing;
      h.registration.emitUpdateFound();
    };
    const pendingCheck = h.updater.checkForUpdate({ force: true });
    await flushMicrotasks();
    h.registration.installing = null;
    h.registration.waiting = installing;
    installing.setState('installed');

    const okRes = await pendingCheck;
    expect(okRes).toEqual({ ok: true, status: 'available' });

    h.updater.stop();
  });
});
