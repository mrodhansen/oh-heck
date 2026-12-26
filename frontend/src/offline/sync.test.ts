import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, type GameDetail } from '../api';
import { noteApiReady, resetApiStatusForTests } from '../api/health';
import { authApi } from '../auth';
import { gameScorecard } from '../shareGame';
import {
  applyServerUpdates, getCachedGame, getCachedTournament, outboxAdd, outboxAll, type OutboxOp,
} from './db';
import { hasPendingGameChanges, readGameList } from './gameList';
import { createLocalGame, localSetBids, localSetSuperPlay, localSetTricks, toSummary } from './localEngine';
import { createLocalTournament, localAddPlayer } from './localTournament';
import { createGameNote } from './notes';
import { flushOutbox, pullFromServer } from './sync';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('navigator', { onLine: true });
  noteApiReady();
});

afterEach(() => {
  resetApiStatusForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Syncing game results', () => {
  const game = createLocalGame(['Lee', 'Sam'], 'Friday');
  const edit: OutboxOp = {
    id: 'a', createdAt: game.createdAt, type: 'updateNotes',
    payload: { gameId: game.id, notes: [] },
  };

  it('does not publish an offline edit locally if its upload could not be queued', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    noteApiReady();
    await applyServerUpdates({ games: [game] });
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (this.name === 'outbox') throw new Error('Device storage full');
      return put.call(this, value, key);
    });
    await expect(api.updateNotes(game.id, [createGameNote('Offline')])).rejects.toThrow('Device storage full');
    expect(await outboxAll()).toEqual([]);
    expect((await api.getGame(game.id)).notes).toEqual([]);
  });

  it('uploads trump before bids and only the final card history after an undo in Super scorer', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    noteApiReady();
    vi.setSystemTime(new Date('2026-03-12T12:00:00Z'));
    const match = await api.createGame(['Lee', 'Sam'], 'Friday', { superScorer: true });
    const trumpCard = { s: 'H', r: 'A' } as const;
    const bids = match.players.map(({ id }) => ({ playerId: id, bid: 0 }));
    const play = { playerId: match.players[0].id, card: { s: 'S', r: 'K' } } as const;
    await api.setSuperPlay(match.id, 1, { trumpCard, plays: [] });
    await api.setBids(match.id, 1, bids);
    await api.setSuperPlay(match.id, 1, { trumpCard, plays: [play] });
    await api.setSuperPlay(match.id, 1, { trumpCard, plays: [] });
    const corrected = { ...play, card: { s: 'C', r: '7' } } as const;
    await api.setSuperPlay(match.id, 1, { trumpCard, plays: [corrected] });
    expect(await outboxAll()).toMatchObject([
      { type: 'createGame' },
      { type: 'setSuperPlay', payload: { trumpCard, plays: [] } },
      { type: 'setBids', payload: { bids } },
      { type: 'setSuperPlay', payload: { trumpCard, plays: [corrected] } },
    ]);
  });

  it('splits long offline sessions at the server limit and retains only unconfirmed edits on failure', async () => {
    for (let n = 1; n <= 101; n++) {
      await outboxAdd({ ...edit, id: String(n).padStart(3, '0') });
    }
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({
        results: Array.from({ length: 100 }, () => ({ ok: true, type: edit.type, data: game })),
      }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetch);
    expect(await flushOutbox()).toMatchObject({ flushed: 100, error: expect.stringContaining('server') });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await outboxAll()).toMatchObject([{ id: '101' }]);
    expect(await hasPendingGameChanges(game.id)).toBe(true);
  });

  it('does not change player identities while scores are still queued for those players', async () => {
    const fetch = vi.fn(async () => Response.json(game));
    vi.stubGlobal('fetch', fetch);
    await outboxAdd(edit);
    await expect(api.claimSeat(game.id, game.players[0].id)).rejects.toThrow(/sync/i);
    await expect(authApi.claim(game.id, game.players[0].id)).rejects.toThrow(/sync/i);
    expect(fetch).not.toHaveBeenCalled();
    expect(await outboxAll()).toEqual([edit]);
  });

  it('preserves all 13 rounds for sharing when only the final score fails to upload', async () => {
    let current = game;
    const bids = game.players.map(({ id }) => ({ playerId: id, bid: 0 }));
    const tricks = (count: number) => game.players.map(({ id, seatIndex }) => ({
      playerId: id, tricksTaken: seatIndex === 0 ? count : 0,
    }));
    for (const round of game.rounds.slice(0, -1)) {
      current = localSetBids(current, round.number, bids);
      current = localSetTricks(current, round.number, tricks(round.handSize));
    }
    const bidding = localSetBids(current, 13, bids);
    const final = localSetTricks(bidding, 13, tricks(7));
    const base = { gameId: game.id, roundNumber: 13 };
    const last: OutboxOp = {
      id: 'b', createdAt: new Date(Date.parse(game.createdAt) + 1).toISOString(),
      type: 'setTricks', payload: { ...base, tricks: tricks(7) },
    };
    await applyServerUpdates({ games: [final] });
    await outboxAdd({
      id: 'a', createdAt: game.createdAt, type: 'setBids', payload: { ...base, bids, forceBurn: false },
    });
    await outboxAdd(last);
    vi.stubGlobal('fetch', async () => Response.json({ results: [
      { ok: true, type: 'setBids', data: bidding },
      { ok: false, type: 'setTricks', error: 'Try again' },
    ] }));
    expect(await flushOutbox()).toEqual({ flushed: 1, error: 'Try again' });
    expect(await outboxAll()).toEqual([last]);
    expect(await hasPendingGameChanges(game.id)).toBe(true);
    expect(gameScorecard(await api.getGame(game.id))).toEqual(gameScorecard(final));
    expect(await readGameList()).toMatchObject([{ id: game.id, status: 'COMPLETED' }]);

    const saved = { ...final, finishedAt: '2026-03-12T14:00:00Z' };
    vi.stubGlobal('fetch', async () => Response.json({ results: [
      { ok: true, type: 'setTricks', data: saved },
    ] }));
    expect(await flushOutbox()).toEqual({ flushed: 1 });
    expect(await hasPendingGameChanges(game.id)).toBe(false);
    expect(await getCachedGame(game.id)).toEqual(saved);
  });

  it('keeps newer changes made during the upload and saves other confirmed games', async () => {
    const other = { ...game, id: 'other', name: 'Saturday' };
    await outboxAdd(edit);
    await outboxAdd({ ...edit, id: 'b', payload: { gameId: other.id, notes: [] } });
    const updated = { ...game, notes: [createGameNote('Newer')] };
    vi.stubGlobal('fetch', async () => {
      const change = { ...edit, id: 'c', payload: { gameId: game.id, notes: updated.notes } };
      await outboxAdd(change, { game: updated, operation: change });
      return Response.json({ results: [
        { ok: true, type: edit.type, data: game },
        { ok: true, type: edit.type, data: other },
      ] });
    });
    expect(await flushOutbox()).toEqual({ flushed: 2 });
    expect(await hasPendingGameChanges(game.id)).toBe(true);
    expect(await getCachedGame(game.id)).toEqual(updated);
    expect(await hasPendingGameChanges(other.id)).toBe(false);
    expect(await getCachedGame(other.id)).toEqual(other);
  });

  it('keeps a change pending if the server confirms a different game', async () => {
    await outboxAdd(edit);
    vi.stubGlobal('fetch', async () => Response.json({ results: [
      { ok: true, type: edit.type, data: { ...game, id: 'wrong-game' } },
    ] }));
    expect(await flushOutbox()).toMatchObject({ flushed: 0, error: expect.stringContaining('mismatch') });
    expect(await outboxAll()).toEqual([edit]);
    expect(await getCachedGame('wrong-game')).toBeUndefined();
  });

  it('protects a local change made while the server was saving a different edit', async () => {
    const notes = [createGameNote('Written offline')];
    vi.stubGlobal('fetch', async () => {
      const change = { ...edit, payload: { gameId: game.id, notes } };
      await outboxAdd(change, { game: { ...game, notes }, operation: change });
      return Response.json({ ...game, notes: [createGameNote('Older')] });
    });
    expect((await api.updateNotes(game.id, [createGameNote('Older')])).notes).toEqual(notes);
    expect(await getCachedGame(game.id)).toEqual({ ...game, notes });
    expect(await hasPendingGameChanges(game.id)).toBe(true);
  });

  it('keeps an offline roster change if the tournament page finishes loading later', async () => {
    const tournament = createLocalTournament({ id: 'weekend', targetPlayerCount: 4 });
    const updated = localAddPlayer(tournament, 'Lee', 'lee');
    vi.stubGlobal('fetch', async () => {
      const operation = {
        type: 'addTournamentPlayer' as const,
        payload: { tournamentId: tournament.id, id: 'lee', name: 'Lee' },
      };
      await outboxAdd({ ...operation, id: 'join', createdAt: game.createdAt }, { tournament: updated, operation });
      return Response.json(tournament);
    });
    expect(await api.getTournament(tournament.id)).toEqual(updated);
    expect(await getCachedTournament(tournament.id)).toEqual(updated);
    expect(await outboxAll()).toHaveLength(1);
  });

  it('does not overwrite local scores when a background download finishes late', async () => {
    const updated = { ...game, notes: [createGameNote('Saved while downloading')] };
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/games')) return Response.json([toSummary(game)]);
      if (url.endsWith(`/games/${game.id}`)) {
        const change = { ...edit, payload: { gameId: game.id, notes: updated.notes } };
        await outboxAdd(change, { game: updated, operation: change });
        return Response.json(game);
      }
      return Response.json([]);
    });
    await pullFromServer();
    expect(await getCachedGame<GameDetail>(game.id)).toEqual(updated);
  });

  it('stops downloading games when the device goes offline mid-refresh', async () => {
    const device = { onLine: true };
    vi.stubGlobal('navigator', device);
    const fetch = vi.fn(async () => {
      device.onLine = false;
      return Response.json([toSummary(game)]);
    });
    vi.stubGlobal('fetch', fetch);
    await pullFromServer();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('Retrying after a lost server reply', () => {
  const game = createLocalGame(['Lee', 'Sam'], 'Saturday');
  const base = { gameId: game.id, roundNumber: 1 };
  const bids = game.players.map(({ id }) => ({ playerId: id, bid: 0 }));
  const tricks = game.players.map(({ id, seatIndex }) => ({ playerId: id, tricksTaken: seatIndex ? 0 : 7 }));
  const bidOp: OutboxOp = {
    id: 'b', createdAt: game.createdAt, type: 'setBids', payload: { ...base, bids, forceBurn: false },
  };
  const trickOp: OutboxOp = {
    id: 't', createdAt: game.createdAt, type: 'setTricks', payload: { ...base, tricks },
  };
  const first = localSetTricks(localSetBids(game, 1, bids), 1, tricks);
  const saved = { ...first, startedAt: '2026-07-01T12:00:00Z' };
  const message = 'Can only set bids on current round (2)';
  const rejected = (type: OutboxOp['type']) => Response.json({ results: [{ type, ok: false, error: message }] });

  it('recognizes an already saved hand and sends only the remaining changes in order', async () => {
    const notes = [createGameNote('After scoring')];
    await applyServerUpdates({ games: [{ ...first, notes }] });
    await outboxAdd(bidOp);
    await outboxAdd(trickOp);
    await outboxAdd({
      id: 'n', createdAt: game.createdAt, type: 'updateNotes', payload: { gameId: game.id, notes },
    });
    const fetch = vi.fn()
      .mockResolvedValueOnce(rejected('setBids'))
      .mockResolvedValueOnce(Response.json(saved))
      .mockResolvedValueOnce(Response.json({ results: [{ type: 'updateNotes', ok: true, data: { ...saved, notes } }] }));
    vi.stubGlobal('fetch', fetch);
    expect(await flushOutbox()).toEqual({ flushed: 3 });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[1][0]).toMatch(new RegExp(`/games/${game.id}$`));
    expect(JSON.parse(fetch.mock.calls[2][1].body).operations).toEqual([
      { type: 'updateNotes', payload: { gameId: game.id, notes } },
    ]);
    expect(await getCachedGame(game.id)).toEqual({ ...saved, notes });
    expect(await outboxAll()).toEqual([]);
  });

  it('never treats a different score, player, or game as confirmation of the same hand', async () => {
    await applyServerUpdates({ games: [first] });
    await outboxAdd(bidOp);
    await outboxAdd(trickOp);
    const [round, ...rest] = first.rounds;
    const [lee, sam] = round.entries;
    for (const response of [
      { ...saved, id: 'different-game' },
      { ...saved, rounds: [{ ...round, forceBurn: true }, ...rest] },
      ...[{ bid: 1 }, { tricksTaken: 6 }, { points: 0 }, { playerId: 'different-player' }].map((change) => ({
        ...saved, rounds: [{ ...round, entries: [{ ...lee, ...change }, sam] }, ...rest],
      })),
    ]) {
      vi.stubGlobal('fetch', vi.fn()
        .mockResolvedValueOnce(rejected('setBids'))
        .mockResolvedValueOnce(Response.json(response)));
      expect(await flushOutbox()).toMatchObject({ flushed: 0, error: expect.any(String) });
      expect(await outboxAll()).toHaveLength(2);
      expect(await getCachedGame(game.id)).toEqual(first);
    }
  });

  it('checks the played cards as well as the points before accepting a Super scorer replay', async () => {
    const trumpCard = { s: 'H', r: 'A' } as const;
    const plays = (opening: '2' | 'K') => ([opening, '3', '4', '5', '6', '7', '8'] as const).flatMap(
      (rank) => game.players.map(({ id, seatIndex }) => ({
        playerId: id, card: { r: rank, s: seatIndex ? 'D' : 'S' },
      } as const)),
    );
    const trump = localSetSuperPlay({ ...game, superScorer: true }, 1, trumpCard, []);
    const bidding = localSetBids(trump, 1, bids);
    const local = localSetSuperPlay(bidding, 1, trumpCard, plays('2'));
    const other = localSetSuperPlay(bidding, 1, trumpCard, plays('K'));
    expect(other.standings).toEqual(local.standings);
    await applyServerUpdates({ games: [local] });
    await outboxAdd({
      id: 'cards', createdAt: game.createdAt, type: 'setSuperPlay',
      payload: { ...base, trumpCard, plays: plays('2') },
    });
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(rejected('setSuperPlay'))
      .mockResolvedValueOnce(Response.json(other))
      .mockResolvedValueOnce(rejected('setSuperPlay'))
      .mockResolvedValueOnce(Response.json(local)));
    expect(await flushOutbox()).toMatchObject({ flushed: 0, error: expect.any(String) });
    expect(await hasPendingGameChanges(game.id)).toBe(true);
    expect(await flushOutbox()).toEqual({ flushed: 1 });
    expect(await hasPendingGameChanges(game.id)).toBe(false);
  });
});
