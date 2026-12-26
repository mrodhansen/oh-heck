import { apiBaseUrl } from './baseUrl';

export type ApiStatus = 'unknown' | 'offline' | 'waking' | 'ready';

const API_URL = apiBaseUrl();
const WAKE_POLL_MS = 2_000;

const listeners = new Set<(status: ApiStatus) => void>();

let status: ApiStatus = 'unknown';
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let started = false;
let activeProbe: AbortController | null = null;

export function getApiStatus(): ApiStatus {
  return status;
}

export function isApiReady(): boolean {
  return status === 'ready';
}

export function onApiStatusChange(
  fn: (status: ApiStatus) => void,
): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function isHoldingPage(contentType: string, body: string): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes('application/json')) return false;
  if (ct.includes('text/html')) return true;
  const t = body.trimStart().toLowerCase();
  return t.startsWith('<!doctype') || t.startsWith('<html');
}

export function isHealthOkBody(body: unknown): body is { ok: true } {
  if (typeof body !== 'object' || body === null) return false;
  return Reflect.get(body, 'ok') === true;
}

export function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

export async function probeHealth(signal?: AbortSignal): Promise<ApiStatus> {
  if (!isOnline()) return 'offline';

  try {
    const res = await fetch(`${API_URL}/health`, { credentials: 'include', cache: 'no-store', signal });
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      return 'waking';
    }
    const text = await res.text();
    const ct = res.headers.get('content-type') ?? '';
    if (!res.ok || isHoldingPage(ct, text) || !ct.includes('application/json')) {
      return 'waking';
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      return 'waking';
    }
    return isHealthOkBody(parsed) ? 'ready' : 'waking';
  } catch {
    return isOnline() ? 'waking' : 'offline';
  }
}

function stopPolling(): void {
  if (pollTimer !== null) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

function setStatus(reported: ApiStatus): void {
  // A cached response can arrive while the device is still offline.
  const next = isOnline() ? reported : 'offline';
  if (next === 'ready' || next === 'offline') {
    activeProbe?.abort();
    activeProbe = null;
  }
  if (next === 'ready') {
    stopPolling();
  } else if (started && pollTimer === null && !activeProbe) {
    // After an offline reload the browser can miss the online event. Check
    // its local flag until it changes, without sending requests offline.
    pollTimer = setTimeout(runProbe, WAKE_POLL_MS);
  }
  if (status === next) return;
  status = next;
  for (const fn of listeners) fn(status);
}

async function runProbe(): Promise<void> {
  stopPolling();
  if (!isOnline()) {
    setStatus('offline');
    return;
  }
  if (activeProbe) return;
  const probe = new AbortController();
  activeProbe = probe;
  if (status !== 'ready') setStatus('waking');
  const next = await probeHealth(probe.signal);
  if (probe.signal.aborted) return;
  activeProbe = null;
  setStatus(next);
}

export function noteApiReady(): void {
  setStatus('ready');
}

export function noteApiStarting(): void {
  setStatus('waking');
}

export function startApiStatusWatcher(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  window.addEventListener('online', runProbe);
  window.addEventListener('offline', runProbe);
  void runProbe();
}

export function resetApiStatusForTests(): void {
  stopPolling();
  status = 'unknown';
  started = false;
  activeProbe?.abort();
  activeProbe = null;
  if (typeof window !== 'undefined') {
    window.removeEventListener('online', runProbe);
    window.removeEventListener('offline', runProbe);
  }
  listeners.clear();
}
