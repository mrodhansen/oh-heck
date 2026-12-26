import type { GameDetail } from '../api';
import { withTimeout } from '../withTimeout';
import {
  assertCastMessageSize,
  CAST_NAMESPACE,
  getCastAppId,
  toCastBoardMessage,
} from './snapshot';

const CAST_WAIT_MS = 6_000;
const DEVICE_PICKER_MS = 60_000;
const UNAVAILABLE = 'Casting is unavailable. Open the TV board or copy the link.';

let loading: Promise<CastFrameworkLike> | null = null;

export function loadCastSender(): Promise<CastFrameworkLike> {
  if (window.cast?.framework) return Promise.resolve(window.cast.framework);
  if (window.__ohHeckCastAvailable === false) {
    return Promise.reject(new Error(UNAVAILABLE));
  }
  if (loading) return loading;
  const sender = new Promise<CastFrameworkLike>((resolve, reject) => {
    window.__ohHeckOnCastReady = (available) => {
      if (available && window.cast?.framework) resolve(window.cast.framework);
      else reject(new Error(UNAVAILABLE));
    };
  });
  loading = withTimeout(sender, CAST_WAIT_MS, UNAVAILABLE).finally(() => {
    loading = null;
    delete window.__ohHeckOnCastReady;
  });
  return loading;
}

let initialized: CastContextLike | null = null;

export async function initCast() {
  const framework = await loadCastSender();
  const context = framework.CastContext.getInstance();
  if (context !== initialized) {
    const autoJoin = window.chrome?.cast?.AutoJoinPolicy?.ORIGIN_SCOPED;
    context.setOptions({
      receiverApplicationId: getCastAppId(),
      androidReceiverCompatible: true,
      ...(autoJoin ? { autoJoinPolicy: autoJoin } : {}),
    });
    initialized = context;
  }
  return { context, sessionEvent: framework.CastContextEventType.SESSION_STATE_CHANGED };
}

export async function startCastSession(): Promise<CastSessionLike> {
  const { context } = await initCast();
  const active = context.getCurrentSession();
  if (active) return active;
  await withTimeout(context.requestSession(), DEVICE_PICKER_MS, 'No TV selected. Try again.');
  const session = context.getCurrentSession();
  if (!session) throw new Error('Could not connect to a TV. Try again.');
  return session;
}

export async function sendCastBoard(session: CastSessionLike, game: GameDetail): Promise<void> {
  const message = toCastBoardMessage(game);
  assertCastMessageSize(message);
  await withTimeout(session.sendMessage(CAST_NAMESPACE, message), CAST_WAIT_MS, 'Could not update the TV.');
}
