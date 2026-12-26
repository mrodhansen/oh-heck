import { describe, expect, it } from 'vitest';
import type { StatsGame } from '../api';
import { emptyGameSearch, filterStatsGames, gameListDateKey, savedGameSearch } from './statsGamesFilter';

describe('Returning from a scoreboard', () => {
  it('restores the player list, date filters, search term and results page together', () => {
    const state = {
      showAll: true,
      search: { name: 'Friday', from: '2026-05-20', to: '2026-06-05', expanded: false, page: 2 },
    };
    expect(savedGameSearch(state)).toEqual(state);
  });

  it('opens a fresh view for unrelated or incomplete history entries', () => {
    expect(savedGameSearch(null)).toBeNull();
    expect(savedGameSearch({ from: 'account' })).toBeNull();
    expect(savedGameSearch({ search: { name: 'Friday' }, showAll: true })).toBeNull();
    expect(savedGameSearch({ search: emptyGameSearch, showAll: 'no' })).toBeNull();
  });

  it('rejects a page number that cannot be used for pagination', () => {
    for (const page of [0, -1, 1.5, NaN, '2']) {
      expect(savedGameSearch({ showAll: false, search: { ...emptyGameSearch, page } })).toBeNull();
    }
  });
});

function game(partial: Partial<StatsGame> & Pick<StatsGame, 'id'>): StatsGame {
  return {
    name: 'Friday kitchen table',
    status: 'COMPLETED',
    createdAt: '2026-08-12T21:00:00.000Z',
    finishedAt: '2026-08-12T22:00:00.000Z',
    playerCount: 2,
    players: ['demo', 'Mom'],
    winner: 'demo',
    winnerScore: 55,
    highScore: 55,
    lowScore: 47,
    avgScore: 51,
    roundsCompleted: 13,
    forceBurns: 0,
    isHighTable: false,
    standings: [],
    ...partial,
  };
}

describe('gameListDateKey', () => {
  it('formats a valid timestamp as a local calendar day', () => {
    const key = gameListDateKey('2026-08-12T22:00:00.000Z');
    expect(key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('returns empty for invalid dates', () => {
    expect(gameListDateKey('not-a-date')).toBe('');
  });
});

describe('filterStatsGames', () => {
  const games = [
    game({
      id: 'a',
      name: 'Friday kitchen table',
      players: ['demo', 'Mom'],
      winner: 'demo',
      finishedAt: '2026-08-12T22:00:00.000Z',
    }),
    game({
      id: 'b',
      name: 'Sunday night',
      players: ['Jordan', 'Casey'],
      winner: 'Morgan',
      finishedAt: '2026-08-01T18:00:00.000Z',
    }),
    game({
      id: 'c',
      name: 'Tuesday trio',
      players: ['Alex', 'Sam', 'Pat'],
      winner: 'Sam',
      finishedAt: '2026-07-20T18:00:00.000Z',
    }),
  ];

  it('matches game title, player, or winner (case-insensitive)', () => {
    expect(filterStatsGames(games, { name: 'kitchen', from: '', to: '' }).map((g) => g.id)).toEqual([
      'a',
    ]);
    expect(filterStatsGames(games, { name: 'MOM', from: '', to: '' }).map((g) => g.id)).toEqual([
      'a',
    ]);
    expect(filterStatsGames(games, { name: 'sam', from: '', to: '' }).map((g) => g.id)).toEqual([
      'c',
    ]);
  });

  it('filters by local from/to date inclusive', () => {
    const mid = gameListDateKey('2026-08-01T18:00:00.000Z');
    const late = gameListDateKey('2026-08-12T22:00:00.000Z');
    expect(filterStatsGames(games, { name: '', from: mid, to: late }).map((g) => g.id)).toEqual([
      'a',
      'b',
    ]);
    expect(filterStatsGames(games, { name: '', from: late, to: '' }).map((g) => g.id)).toEqual([
      'a',
    ]);
    expect(filterStatsGames(games, { name: '', from: '', to: mid }).map((g) => g.id)).toEqual([
      'b',
      'c',
    ]);
  });

  it('applies name and date together', () => {
    const late = gameListDateKey('2026-08-12T22:00:00.000Z');
    expect(
      filterStatsGames(games, { name: 'demo', from: late, to: late }).map((g) => g.id),
    ).toEqual(['a']);
    expect(
      filterStatsGames(games, { name: 'demo', from: '', to: '2026-07-31' }).map((g) => g.id),
    ).toEqual([]);
  });
});
