import { describe, expect, it } from 'vitest';
import type { GameDetail } from '../api';
import { pendingGameId, type OutboxOp } from './db';
import { gameIdsWithPendingOps, gameShortcuts, mergeGameList } from './gameList';
import { createLocalGame, toSummary } from './localEngine';

describe('Home and History', () => {
  const ordinary = createLocalGame(['Sam', 'Lee'], 'Friday');
  const table = { ...ordinary, id: 'table-game', tournamentId: 'cup', tournamentTableId: 'table' };

  it('keeps the game just opened on this device first without reordering History', () => {
    const history = ['newest', 'second', 'third', 'mine'].map((id) => ({ ...toSummary(ordinary), id }));
    expect(gameShortcuts(history, 'mine').map((game) => game.id)).toEqual(['mine', 'newest', 'second']);
    expect(history.map((game) => game.id)).toEqual(['newest', 'second', 'third', 'mine']);
    expect(gameShortcuts(history, 'second').map((game) => game.id)).toEqual(['second', 'newest', 'third']);
  });

  it('ignores a completed or unavailable last game when picking shortcuts', () => {
    const game = toSummary(ordinary);
    const finished = { ...game, id: 'finished', status: 'COMPLETED' as const };
    expect(gameShortcuts([finished, game], finished.id)).toEqual([game]);
    expect(gameShortcuts([game], 'missing')).toEqual([game]);
    expect(gameShortcuts([finished], undefined)).toEqual([]);
  });

  it('keeps tournament tables out of the list even with an old saved summary or pending edits', () => {
    const regular = toSummary(ordinary);
    const saved = [regular, toSummary(table)];
    expect(mergeGameList(saved, [table], new Set())).toEqual([regular]);
    expect(mergeGameList([], [ordinary, table], new Set([table.id]))).toEqual([regular]);
  });

  it('keeps online scoreboards out of the list after they have been viewed', () => {
    const live: GameDetail = { ...ordinary, id: 'live', playMode: 'ONLINE' };
    expect(mergeGameList([toSummary(live)], [], new Set())).toEqual([]);
    expect(mergeGameList([], [live], new Set())).toEqual([]);
  });

  it('combines games by date and only replaces server scores with unsynced changes', () => {
    const local = { ...ordinary, createdAt: '2025-07-12T00:00:00.000Z' };
    const server = { ...toSummary(local), currentRound: 3 };
    const previous = { ...server, id: 'older', createdAt: '2024-07-12T00:00:00.000Z' };
    const recent = { ...ordinary, id: 'new', createdAt: '2026-07-12T00:00:00.000Z' };
    const pending = new Set([local.id]);
    expect(mergeGameList([previous, server], [recent, local], pending)).toEqual([
      toSummary(recent), toSummary(local), previous,
    ]);
    expect(mergeGameList([server], [local], new Set())).toEqual([server]);
  });

  it('protects a new tournament game from cache clearing before the first bid', () => {
    const op = { id: 'operation', createdAt: ordinary.createdAt };
    const start: OutboxOp = {
      ...op,
      type: 'startTournamentTable',
      payload: { gameId: table.id, tournamentId: 'cup', tableId: 'table', playerIds: ['sam', 'lee'] },
    };
    expect(pendingGameId(start)).toBe(table.id);
    expect(gameIdsWithPendingOps([
      start,
      { ...op, type: 'createGame', payload: { id: ordinary.id, playerNames: ['Sam', 'Lee'], playerIds: ['sam', 'lee'] } },
      { ...op, type: 'updateNotes', payload: { gameId: ordinary.id, notes: [] } },
      { ...op, type: 'createTournament', payload: { id: 'cup', targetPlayerCount: 2 } },
    ])).toEqual(new Set([table.id, ordinary.id]));
  });
});
