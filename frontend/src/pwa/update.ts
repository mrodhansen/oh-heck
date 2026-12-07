const SKIP_WAITING_MESSAGE = { type: 'SKIP_WAITING' } as const;
const AUTO_CHECK_COOLDOWN_MS = 30_000;
const PERIODIC_CHECK_MS = 15 * 60_000;
const APPLY_TIMEOUT_MS = 3_000;
const INSTALL_WAIT_TIMEOUT_MS = 15_000;

export type PwaUpdateStatus = 'idle' | 'available' | 'updating';

export type PwaUpdateState = {
  readonly status: PwaUpdateStatus;
  readonly dismissed: boolean;
  readonly error: string | null;
};

export type PwaUpdateCheckResult =
  | { ok: true; status: 'available' | 'up-to-date' }
  | {
      ok: false;
      reason: 'offline' | 'unsupported' | 'failed';
      message: string;
    };

export interface ServiceWorkerLike {
  readonly state: ServiceWorkerState;
  postMessage(message: unknown): void;
  addEventListener(type: 'statechange', listener: () => void): void;
  removeEventListener(type: 'statechange', listener: () => void): void;
}

export interface ServiceWorkerRegistrationLike {
  readonly installing: ServiceWorkerLike | null;
  readonly waiting: ServiceWorkerLike | null;
  readonly active: ServiceWorkerLike | null;
  update(): Promise<unknown>;
  addEventListener(type: 'updatefound', listener: () => void): void;
  removeEventListener(type: 'updatefound', listener: () => void): void;
}

export interface ServiceWorkerContainerLike {
  readonly controller: ServiceWorkerLike | null;
  register(
    scriptURL: string,
    options?: RegistrationOptions,
  ): Promise<ServiceWorkerRegistrationLike>;
  addEventListener(type: 'controllerchange', listener: () => void): void;
  removeEventListener(type: 'controllerchange', listener: () => void): void;
}

export type PwaUpdaterDeps = {
  serviceWorker: ServiceWorkerContainerLike | null;
  swUrl: string;
  scope: string;
  enabled: boolean;
  isOnline: () => boolean;
  isVisible: () => boolean;
  reload: () => void;
  now: () => number;
  addWindowListener: (
    type: 'focus' | 'online' | 'pageshow',
    listener: () => void,
  ) => () => void;
  addVisibilityListener: (listener: () => void) => () => void;
  autoCheckCooldownMs?: number;
  periodicCheckMs?: number;
  applyTimeoutMs?: number;
  installWaitTimeoutMs?: number;
};

export interface PwaUpdater {
  getState(): PwaUpdateState;
  subscribe(listener: (state: PwaUpdateState) => void): () => void;
  start(): void;
  stop(): void;
  checkForUpdate(opts?: { force?: boolean }): Promise<PwaUpdateCheckResult>;
  applyUpdate(): void;
  dismiss(): void;
}

const INITIAL_STATE: PwaUpdateState = {
  status: 'idle',
  dismissed: false,
  error: null,
};

function waitForInstallOutcome(
  worker: ServiceWorkerLike,
  timeoutMs: number,
): Promise<ServiceWorkerState | 'timeout'> {
  if (worker.state !== 'installing') {
    return Promise.resolve(worker.state);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (outcome: ServiceWorkerState | 'timeout') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.removeEventListener('statechange', onStateChange);
      resolve(outcome);
    };
    const onStateChange = () => {
      if (worker.state !== 'installing') {
        finish(worker.state);
      }
    };
    const timer = setTimeout(() => finish('timeout'), timeoutMs);
    worker.addEventListener('statechange', onStateChange);
  });
}

export function createPwaUpdater(deps: PwaUpdaterDeps): PwaUpdater {
  const autoCooldownMs = deps.autoCheckCooldownMs ?? AUTO_CHECK_COOLDOWN_MS;
  const periodicMs = deps.periodicCheckMs ?? PERIODIC_CHECK_MS;
  const applyTimeoutMs = deps.applyTimeoutMs ?? APPLY_TIMEOUT_MS;
  const installWaitMs = deps.installWaitTimeoutMs ?? INSTALL_WAIT_TIMEOUT_MS;

  const listeners = new Set<(state: PwaUpdateState) => void>();
  const watchedWorkers = new WeakSet<ServiceWorkerLike>();

  let state: PwaUpdateState = INITIAL_STATE;
  let started = false;
  let hadController = false;
  let controllerAlreadyChanged = false;
  let didReload = false;
  let lastAutoCheckAt = -Infinity;
  let dismissedWorker: ServiceWorkerLike | null = null;
  let dismissedAfterControllerChange = false;
  let registration: ServiceWorkerRegistrationLike | null = null;
  let registerPromise: Promise<ServiceWorkerRegistrationLike | null> | null =
    null;
  let registerError: string | null = null;
  let checkInFlight: Promise<PwaUpdateCheckResult> | null = null;
  let applyTimer: ReturnType<typeof setTimeout> | null = null;
  let periodicTimer: ReturnType<typeof setInterval> | null = null;
  const cleanups: Array<() => void> = [];

  function setState(next: PwaUpdateState): void {
    if (
      state.status === next.status &&
      state.dismissed === next.dismissed &&
      state.error === next.error
    ) {
      return;
    }
    state = next;
    for (const fn of listeners) fn(state);
  }

  function clearApplyTimer(): void {
    if (applyTimer !== null) {
      clearTimeout(applyTimer);
      applyTimer = null;
    }
  }

  function triggerReloadOnce(): void {
    if (didReload) return;
    didReload = true;
    clearApplyTimer();
    deps.reload();
  }

  function markAvailable(
    worker: ServiceWorkerLike | null,
    forceShow = false,
  ): void {
    const isSameDismissed =
      !forceShow &&
      state.dismissed &&
      ((worker !== null && worker === dismissedWorker) ||
        (worker === null && dismissedAfterControllerChange));
    if (!isSameDismissed) {
      dismissedWorker = null;
      dismissedAfterControllerChange = false;
    }
    setState({
      status: 'available',
      dismissed: isSameDismissed,
      error: null,
    });
  }

  function watchInstallingWorker(worker: ServiceWorkerLike | null): void {
    if (!worker || watchedWorkers.has(worker)) return;
    watchedWorkers.add(worker);
    const onStateChange = () => {
      if (worker.state === 'installed') {
        const controlled =
          hadController || Boolean(deps.serviceWorker?.controller);
        if (controlled) {
          markAvailable(worker);
        }
      }
      if (worker.state === 'activated' || worker.state === 'redundant') {
        worker.removeEventListener('statechange', onStateChange);
      }
    };
    worker.addEventListener('statechange', onStateChange);
    cleanups.push(() => {
      worker.removeEventListener('statechange', onStateChange);
    });
  }

  function onUpdateFound(): void {
    if (!registration) return;
    watchInstallingWorker(registration.installing);
  }

  function onControllerChange(): void {
    if (state.status === 'updating') {
      triggerReloadOnce();
      return;
    }
    if (hadController) {
      controllerAlreadyChanged = true;
      markAvailable(null);
      return;
    }
    hadController = true;
  }

  function runBackgroundCheck(): void {
    if (!deps.isOnline() || !deps.isVisible()) return;
    void checkForUpdate({ force: false });
  }

  function start(): void {
    if (started || !deps.enabled || !deps.serviceWorker) return;
    started = true;
    const sw = deps.serviceWorker;
    hadController = Boolean(sw.controller);

    sw.addEventListener('controllerchange', onControllerChange);
    cleanups.push(() => {
      sw.removeEventListener('controllerchange', onControllerChange);
    });

    registerPromise = sw
      .register(deps.swUrl, {
        scope: deps.scope,
        updateViaCache: 'none',
      })
      .then((reg) => {
        if (!started) return null;
        registration = reg;
        registerError = null;
        reg.addEventListener('updatefound', onUpdateFound);
        cleanups.push(() => {
          reg.removeEventListener('updatefound', onUpdateFound);
        });
        if (reg.waiting) {
          markAvailable(reg.waiting);
        } else if (reg.installing) {
          watchInstallingWorker(reg.installing);
        }
        return reg;
      })
      .catch(() => {
        registerError = 'Could not connect to the app update service.';
        return null;
      });

    cleanups.push(
      deps.addVisibilityListener(() => {
        if (deps.isVisible()) {
          runBackgroundCheck();
        }
      }),
    );
    cleanups.push(
      deps.addWindowListener('focus', () => {
        runBackgroundCheck();
      }),
    );
    cleanups.push(
      deps.addWindowListener('online', () => {
        runBackgroundCheck();
      }),
    );
    cleanups.push(
      deps.addWindowListener('pageshow', () => {
        runBackgroundCheck();
      }),
    );

    periodicTimer = setInterval(() => {
      runBackgroundCheck();
    }, periodicMs);
  }

  function stop(): void {
    clearApplyTimer();
    if (periodicTimer !== null) {
      clearInterval(periodicTimer);
      periodicTimer = null;
    }
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      fn?.();
    }
    started = false;
  }

  async function checkForUpdate(
    opts?: { force?: boolean },
  ): Promise<PwaUpdateCheckResult> {
    const force = opts?.force ?? false;
    if (!deps.enabled || !deps.serviceWorker) {
      return {
        ok: false,
        reason: 'unsupported',
        message: 'App updates are only checked in the installed web app.',
      };
    }
    if (!started) {
      start();
    }
    if (!deps.isOnline()) {
      return {
        ok: false,
        reason: 'offline',
        message: "You're offline. Connect to the internet to check for updates.",
      };
    }
    if (state.status === 'available') {
      if (force) {
        markAvailable(registration?.waiting ?? null, true);
      }
      return { ok: true, status: 'available' };
    }
    if (!force && deps.now() - lastAutoCheckAt < autoCooldownMs) {
      return { ok: true, status: 'up-to-date' };
    }
    if (checkInFlight) return checkInFlight;

    checkInFlight = (async (): Promise<PwaUpdateCheckResult> => {
      const reg = registration ?? (await registerPromise);
      if (!reg) {
        return {
          ok: false,
          reason: 'failed',
          message:
            registerError ?? 'App update service is not ready yet. Try again.',
        };
      }

      lastAutoCheckAt = deps.now();
      try {
        await reg.update();
      } catch {
        return {
          ok: false,
          reason: 'failed',
          message: 'Could not check for updates right now. Try again shortly.',
        };
      }

      if (reg.waiting) {
        markAvailable(reg.waiting, force);
        return { ok: true, status: 'available' };
      }
      if (getState().status === 'available') {
        if (force) markAvailable(null, true);
        return { ok: true, status: 'available' };
      }

      const installing = reg.installing;
      if (installing) {
        watchInstallingWorker(installing);
        const outcome = await waitForInstallOutcome(installing, installWaitMs);
        if (reg.waiting) {
          markAvailable(reg.waiting, force);
          return { ok: true, status: 'available' };
        }
        if (getState().status === 'available') {
          if (force) markAvailable(null, true);
          return { ok: true, status: 'available' };
        }
        if (outcome === 'installed') {
          if (hadController || deps.serviceWorker?.controller) {
            markAvailable(installing, force);
            return { ok: true, status: 'available' };
          }
          return { ok: true, status: 'up-to-date' };
        }
        if (outcome === 'redundant' || outcome === 'timeout') {
          return {
            ok: false,
            reason: 'failed',
            message: 'Update download did not finish. Try again in a moment.',
          };
        }
      }

      return { ok: true, status: 'up-to-date' };
    })().finally(() => {
      checkInFlight = null;
    });

    return checkInFlight;
  }

  function applyUpdate(): void {
    if (state.status === 'updating' || state.status !== 'available') return;
    setState({ status: 'updating', dismissed: false, error: null });

    const waiting = registration?.waiting ?? null;
    if (controllerAlreadyChanged || !waiting) {
      triggerReloadOnce();
      return;
    }

    clearApplyTimer();
    applyTimer = setTimeout(() => {
      applyTimer = null;
      if (didReload) return;
      if (!registration?.waiting) {
        triggerReloadOnce();
        return;
      }
      setState({
        status: 'available',
        dismissed: false,
        error:
          'Could not reload automatically. Close and reopen the app to apply the update.',
      });
    }, applyTimeoutMs);

    try {
      waiting.postMessage(SKIP_WAITING_MESSAGE);
    } catch {
      clearApplyTimer();
      if (!registration?.waiting) {
        triggerReloadOnce();
        return;
      }
      setState({
        status: 'available',
        dismissed: false,
        error:
          'Could not apply the update. Close and reopen the app to get the latest version.',
      });
    }
  }

  function dismiss(): void {
    if (state.status !== 'available') return;
    dismissedWorker = registration?.waiting ?? null;
    dismissedAfterControllerChange =
      controllerAlreadyChanged && dismissedWorker === null;
    setState({ status: 'available', dismissed: true, error: null });
  }

  function getState(): PwaUpdateState {
    return state;
  }

  return {
    getState,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start,
    stop,
    checkForUpdate,
    applyUpdate,
    dismiss,
  };
}

function createBrowserUpdater(): PwaUpdater {
  const base = import.meta.env.BASE_URL || '/';
  const scope = base.endsWith('/') ? base : `${base}/`;
  const swUrl = `${scope}sw.js`;
  const hasBrowser =
    typeof window !== 'undefined' && typeof navigator !== 'undefined';

  return createPwaUpdater({
    serviceWorker:
      hasBrowser && 'serviceWorker' in navigator
        ? navigator.serviceWorker
        : null,
    swUrl,
    scope,
    enabled: Boolean(import.meta.env.PROD),
    isOnline: () => (hasBrowser ? navigator.onLine : true),
    isVisible: () =>
      typeof document === 'undefined'
        ? true
        : document.visibilityState === 'visible',
    reload: () => {
      if (typeof window !== 'undefined') {
        window.location.reload();
      }
    },
    now: () => Date.now(),
    addWindowListener: (type, listener) => {
      if (typeof window === 'undefined') return () => {};
      window.addEventListener(type, listener);
      return () => window.removeEventListener(type, listener);
    },
    addVisibilityListener: (listener) => {
      if (typeof document === 'undefined') return () => {};
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
  });
}

const defaultUpdater = createBrowserUpdater();

export function startPwaUpdateWatcher(): void {
  defaultUpdater.start();
}

export function getPwaUpdateState(): PwaUpdateState {
  return defaultUpdater.getState();
}

export function onPwaUpdateChange(
  listener: (state: PwaUpdateState) => void,
): () => void {
  return defaultUpdater.subscribe(listener);
}

export function checkForAppUpdate(opts?: {
  force?: boolean;
}): Promise<PwaUpdateCheckResult> {
  return defaultUpdater.checkForUpdate(opts);
}

export function applyAppUpdate(): void {
  defaultUpdater.applyUpdate();
}

export function dismissAppUpdate(): void {
  defaultUpdater.dismiss();
}
