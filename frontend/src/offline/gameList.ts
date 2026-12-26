import type { GameDetail, GameSummary } from '../api';
import {
  getAllCachedGames, kvGet, kvSet, LAST_OPENED_GAME, outboxAll, pendingGameId, type OutboxOp,
} from './db';
import { toSummary } from './localEngine';

const SHORTCUT_LIMIT = 3;
const listeners = new Set<() => void>();

export function onGameListChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export async function saveGameList(games: GameSummary[]) {
  await kvSet('gameList', games);
  // Home can show the new list before background downloads of individual games finish.
  for (const listener of listeners) listener();
}

export function gameIdsWithPendingOps(ops: readonly OutboxOp[]) {
  return new Set(ops.map(pendingGameId).filter((id) => id !== null));
}

export async function hasPendingGameChanges(gameId: string) {
  const ops = await outboxAll();
  return ops.some((op) => pendingGameId(op) === gameId);
}

export async function requireSyncedGameForClaim(gameId: string) {
  if (await hasPendingGameChanges(gameId)) {
    throw new Error('Wait for this game to sync before claiming a seat.');
  }
}

export function isStandaloneGame(game: Pick<GameDetail, 'playMode' | 'tournamentId' | 'tournamentTableId'>) {
  return game.playMode !== 'ONLINE' && !game.tournamentId && !game.tournamentTableId;
}

export function mergeGameList(
  summaries: readonly GameSummary[],
  cached: readonly GameDetail[],
  pending: ReadonlySet<string>,
): GameSummary[] {
  const byId = new Map(summaries.filter(isStandaloneGame).map((game) => [game.id, game]));
  for (const game of cached) {
    if (!isStandaloneGame(game)) {
      // Older saved summaries omitted the link to the tournament.
      byId.delete(game.id);
    } else if (pending.has(game.id) || !byId.has(game.id)) {
      byId.set(game.id, toSummary(game));
    }
  }
  return [...byId.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function readGameList(server?: GameSummary[], pending?: ReadonlySet<string>) {
  const [summaries, cached, changes] = await Promise.all([
    server ?? kvGet<GameSummary[]>('gameList'),
    getAllCachedGames<GameDetail>(),
    pending ?? outboxAll().then(gameIdsWithPendingOps),
  ]);
  return mergeGameList(summaries ?? [], cached, changes);
}

export function gameShortcuts(games: readonly GameSummary[], lastOpened: string | undefined) {
  const active = games.filter((game) => game.status !== 'COMPLETED');
  const index = active.findIndex((game) => game.id === lastOpened);
  if (index > 0) active.unshift(...active.splice(index, 1));
  return active.slice(0, SHORTCUT_LIMIT);
}

export async function readGameShortcuts(online: boolean) {
  const [games, lastOpened] = await Promise.all([
    // A saved summary alone isn't enough to reopen a game offline.
    online ? readGameList() : readGameList([], new Set()),
    kvGet<string>(LAST_OPENED_GAME),
  ]);
  return gameShortcuts(games, lastOpened);
}
