import { isApiReady, onApiStatusChange } from '../api/health';
import { httpRequest } from '../api/http';
import type {
  GameDetail,
  GameSummary,
  RoundDetail,
  StatsResponse,
  TournamentDetail,
  TournamentSummary,
} from '../api';
import {
  applyServerUpdates,
  clearGameCache,
  getAllCachedTournaments,
  getCachedGame,
  kvSet,
  outboxAdd,
  outboxAll,
  outboxCount,
  pendingGameId,
  pendingTournamentId,
  type LocalChange,
  type OutboxOp,
} from './db';
import { gameIdsWithPendingOps, readGameList, saveGameList } from './gameList';
import { toTournamentSummary } from './localTournament';
import { newId } from './rules';
import { playsFromRound } from './superPlay';

const MAX_SYNC_OPERATIONS = 100;
const syncPath: Record<OutboxOp['type'], '/games/sync' | '/tournaments/sync'> = {
  createGame: '/games/sync',
  setBids: '/games/sync',
  setTricks: '/games/sync',
  updateRound: '/games/sync',
  updateNotes: '/games/sync',
  setSuperPlay: '/games/sync',
  createTournament: '/tournaments/sync',
  addTournamentPlayer: '/tournaments/sync',
  removeTournamentPlayer: '/tournaments/sync',
  seatTournament: '/tournaments/sync',
  startTournamentTable: '/tournaments/sync',
};

let flushChain: Promise<void> = Promise.resolve();
let lastSyncError: string | null = null;
const listeners = new Set<() => void>();

export function onSyncChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of listeners) fn();
}

export function getLastSyncError(): string | null {
  return lastSyncError;
}

export async function getPendingCount(): Promise<number> {
  return outboxCount();
}

export async function clearLocalGameCache(): Promise<void> {
  await clearGameCache();
  emit();
}

export { isApiReady, isOnline } from '../api/health';

export async function tournamentIdsWithPendingOps(): Promise<Set<string>> {
  const ops = await outboxAll();
  return new Set(ops.map(pendingTournamentId).filter((id) => id !== null));
}

function isGameDetail(value: unknown): value is GameDetail {
  return !!value && typeof value === 'object' && 'id' in value && typeof value.id === 'string' &&
    'players' in value && Array.isArray(value.players) && 'rounds' in value && Array.isArray(value.rounds) &&
    'standings' in value && Array.isArray(value.standings);
}

function isTournamentDetail(value: unknown): value is TournamentDetail {
  return !!value && typeof value === 'object' && 'id' in value && typeof value.id === 'string' &&
    'players' in value && Array.isArray(value.players) && 'tables' in value && Array.isArray(value.tables) &&
    'status' in value;
}

async function postSyncBatch(
  path: string,
  ops: OutboxOp[],
): Promise<{ flushed: number; error?: string; rejected?: boolean }> {
  const body = {
    operations: ops.map((o) => ({ type: o.type, payload: o.payload })),
  };
  const res = await httpRequest<unknown>(path, {
    method: 'POST',
    body: JSON.stringify(body),
  });

  if (!res || typeof res !== 'object' || !('results' in res) || !Array.isArray(res.results) || !res.results.length) {
    return { flushed: 0, error: 'Sync returned no results' };
  }

  // Each operation returns a full snapshot. Only the last one for each
  // confirmed game or tournament belongs in the cache.
  const games = new Map<string, GameDetail>();
  const tournaments = new Map<string, TournamentDetail>();
  const confirmed: string[] = [];
  let error: string | undefined;
  let rejected = false;
  for (const op of ops) {
    const row: unknown = res.results[confirmed.length];
    if (!row || typeof row !== 'object' || !('type' in row) || row.type !== op.type || !('ok' in row)) {
      error = 'Sync incomplete or out of order';
      break;
    }
    if (row.ok !== true || !('data' in row)) {
      rejected = row.ok === false;
      error = 'error' in row && typeof row.error === 'string' && row.error ? row.error : 'Sync failed';
      break;
    }
    const { data } = row;
    if (op.type === 'startTournamentTable') {
      if (!data || typeof data !== 'object' ||
        !('game' in data) || !isGameDetail(data.game) || data.game.id !== op.payload.gameId ||
        !('tournament' in data) || !isTournamentDetail(data.tournament) || data.tournament.id !== op.payload.tournamentId) {
        error = 'Tournament table sync mismatch';
        break;
      }
      tournaments.set(data.tournament.id, data.tournament);
      games.set(data.game.id, data.game);
    } else if (isGameDetail(data) && data.id === pendingGameId(op)) {
      games.set(data.id, data);
    } else if (isTournamentDetail(data) && data.id === pendingTournamentId(op)) {
      tournaments.set(data.id, data);
    } else {
      error = 'Sync result mismatch';
      break;
    }
    confirmed.push(op.id);
  }
  if (confirmed.length) {
    await applyServerUpdates({ confirmed, games: games.values(), tournaments: tournaments.values() });
  }
  return { flushed: confirmed.length, error, rejected };
}

function sameCompletedRound(local: RoundDetail, saved: RoundDetail) {
  if (!local.complete || !saved.complete || saved.handSize !== local.handSize ||
    saved.forceBurn !== local.forceBurn || saved.entries.length !== local.entries.length ||
    saved.trumpCard?.s !== local.trumpCard?.s || saved.trumpCard?.r !== local.trumpCard?.r) return false;
  for (const entry of local.entries) {
    const other = saved.entries.find((e) => e.playerId === entry.playerId);
    if (!other || other.bid !== entry.bid || other.tricksTaken !== entry.tricksTaken ||
      other.points !== entry.points) return false;
  }
  const plays = playsFromRound(local);
  const recorded = playsFromRound(saved);
  return recorded.length === plays.length && plays.every(({ playerId, s, r }, i) =>
    recorded[i].playerId === playerId && recorded[i].s === s && recorded[i].r === r);
}

// The server can finish a round and lose the connection before replying.
// It rejects a second submission for an old round. Only acknowledge the
// consecutive changes whose complete results we can verify on the server.
async function confirmSavedRounds(ops: OutboxOp[]): Promise<number> {
  const first = ops[0].payload;
  if (!('roundNumber' in first)) return 0;
  const local = await getCachedGame<GameDetail>(first.gameId);
  if (!local || !local.rounds.some((r) => r.number === first.roundNumber && r.complete)) return 0;
  const saved = await httpRequest<unknown>(`/games/${first.gameId}`, { cache: 'no-store' });
  if (!isGameDetail(saved) || saved.id !== local.id || saved.playMode !== 'IN_PERSON' ||
    saved.superScorer !== local.superScorer || saved.players.length !== local.players.length ||
    !local.players.every((p) => saved.players.some((s) => s.id === p.id && s.seatIndex === p.seatIndex))) return 0;

  const confirmed: string[] = [];
  for (const { id, payload } of ops) {
    if (!('roundNumber' in payload) || payload.gameId !== saved.id) break;
    const round = local.rounds.find((r) => r.number === payload.roundNumber);
    const remote = saved.rounds.find((r) => r.number === payload.roundNumber);
    if (!round || !remote || !sameCompletedRound(round, remote)) break;
    confirmed.push(id);
  }
  if (confirmed.length) await applyServerUpdates({ confirmed, games: [saved] });
  return confirmed.length;
}

export async function flushOutbox(): Promise<{
  flushed: number;
  error?: string;
}> {
  // Serialize flushes so onlineWrite never races the outbox.
  const run = async (): Promise<{ flushed: number; error?: string }> => {
    if (!isApiReady()) return { flushed: 0 };

    const ops = await outboxAll();
    if (ops.length === 0) return { flushed: 0 };

    emit();
    let flushed = 0;
    try {
      let error: string | undefined;
      while (flushed < ops.length) {
        const path = syncPath[ops[flushed].type];
        if (!path) {
          error = `Unknown outbox op type: ${ops[flushed].type}`;
          break;
        }

        let end = flushed + 1;
        while (end < ops.length && end - flushed < MAX_SYNC_OPERATIONS && syncPath[ops[end].type] === path) {
          end += 1;
        }

        const result = await postSyncBatch(path, ops.slice(flushed, end));
        flushed += result.flushed;
        if (result.rejected) {
          const verified = await confirmSavedRounds(ops.slice(flushed, end));
          if (verified > 0) {
            flushed += verified;
            continue;
          }
        }
        if (result.error) {
          error = result.error;
          break;
        }
      }

      lastSyncError = error ?? null;

      await saveGameList(await readGameList(undefined, gameIdsWithPendingOps(ops)));

      const cachedTourneys = await getAllCachedTournaments<TournamentDetail>();
      await kvSet(
        'tournamentList',
        cachedTourneys
          .map(toTournamentSummary)
          .sort(
            (a, b) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
          ),
      );

      return { flushed, error };
    } catch (e) {
      const error = e instanceof Error ? e.message : 'Sync failed';
      lastSyncError = error;
      return { flushed, error };
    } finally {
      emit();
    }
  };

  const result = flushChain.then(run, run);
  flushChain = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

export async function pullFromServer(): Promise<void> {
  if (!isApiReady()) return;
  const pendingGames = gameIdsWithPendingOps(await outboxAll());
  const pendingTourneys = await tournamentIdsWithPendingOps();
  try {
    const list = await httpRequest<GameSummary[]>('/games');
    await saveGameList(await readGameList(list));

    const warm = list
      .filter((g) => g.status !== 'COMPLETED' && !pendingGames.has(g.id))
      .slice(0, 10);
    for (const g of warm) {
      if (!isApiReady()) return;
      try {
        const detail = await httpRequest<GameDetail>(`/games/${g.id}`);
        await applyServerUpdates({ games: [detail] });
      } catch {
        /* single warm failure OK */
      }
    }

    try {
      const stats = await httpRequest<StatsResponse>('/stats');
      await kvSet('stats', stats);
    } catch {
      /* stats optional on pull */
    }

    try {
      const rules = await httpRequest<import('../types/rules').OhHeckRules>('/rules');
      await kvSet('rules', rules);
    } catch {
      /* rules optional on pull */
    }

    try {
      const tList = await httpRequest<TournamentSummary[]>('/tournaments?all=1');
      const localTs = await getAllCachedTournaments<TournamentDetail>();
      const tById = new Map(tList.map((t) => [t.id, t]));
      for (const t of localTs) {
        if (pendingTourneys.has(t.id) || !tById.has(t.id)) {
          tById.set(t.id, toTournamentSummary(t));
        }
      }
      await kvSet(
        'tournamentList',
        [...tById.values()].sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        ),
      );

      const warmT = tList
        .filter((t) => t.status !== 'COMPLETED' && !pendingTourneys.has(t.id))
        .slice(0, 10);
      for (const row of warmT) {
        if (!isApiReady()) return;
        try {
          const detail = await httpRequest<TournamentDetail>(
            `/tournaments/${row.id}`,
          );
          if (pendingTourneys.has(detail.id)) continue;
          await applyServerUpdates({ tournaments: [detail] });
          for (const tb of detail.tables) {
            if (!isApiReady()) return;
            if (!tb.gameId || pendingGames.has(tb.gameId)) continue;
            if (tb.status === 'COMPLETED') continue;
            try {
              const g = await httpRequest<GameDetail>(`/games/${tb.gameId}`);
              await applyServerUpdates({ games: [g] });
            } catch {
              /* warm table game optional */
            }
          }
        } catch {
          /* single tournament warm failure OK */
        }
      }
    } catch {
      /* tournaments optional on pull */
    }
  } catch {
    /* server down */
  }
}

export async function syncNow(): Promise<void> {
  const flush = await flushOutbox();
  if (flush.error) {
    emit();
    return;
  }
  await pullFromServer();
  emit();
}

export function startSyncListeners(): void {
  if (typeof window === 'undefined') return;
  onApiStatusChange((status) => {
    if (status === 'ready') void syncNow().catch(() => undefined);
  });
  if (isApiReady()) void syncNow().catch(() => undefined);
  // Quiet background retry — no UI
  setInterval(() => {
    if (isApiReady()) void syncNow().catch(() => undefined);
  }, 20_000);
}

export async function enqueue(change: LocalChange): Promise<void> {
  await outboxAdd({ ...change.operation, id: newId(), createdAt: new Date().toISOString() }, change);
  emit();
}
