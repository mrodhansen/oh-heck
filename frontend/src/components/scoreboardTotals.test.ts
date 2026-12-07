import { describe, expect, it } from 'vitest';
import {
  buildRunningTotals,
  formatAppliedPoints,
  requireRunningTotal,
} from './scoreboardTotals';

describe('buildRunningTotals', () => {
  it('accumulates running totals across rounds per player', () => {
    const totals = buildRunningTotals([
      {
        number: 1,
        entries: [
          { playerId: 'jack', points: 6 },
          { playerId: 'montana', points: -1 },
        ],
      },
      {
        number: 2,
        entries: [
          { playerId: 'jack', points: -1 },
          { playerId: 'montana', points: 5 },
        ],
      },
      {
        number: 3,
        entries: [
          { playerId: 'jack', points: 6 },
          { playerId: 'montana', points: 5 },
        ],
      },
    ]);

    expect(requireRunningTotal(totals, 1, 'jack')).toBe(6);
    expect(requireRunningTotal(totals, 2, 'jack')).toBe(5);
    expect(requireRunningTotal(totals, 3, 'jack')).toBe(11);

    expect(requireRunningTotal(totals, 1, 'montana')).toBe(-1);
    expect(requireRunningTotal(totals, 2, 'montana')).toBe(4);
    expect(requireRunningTotal(totals, 3, 'montana')).toBe(9);
  });

  it('sorts rounds by round number before accumulating', () => {
    const totals = buildRunningTotals([
      { number: 3, entries: [{ playerId: 'p1', points: 6 }] },
      { number: 1, entries: [{ playerId: 'p1', points: 6 }] },
      { number: 2, entries: [{ playerId: 'p1', points: -2 }] },
    ]);

    expect(requireRunningTotal(totals, 1, 'p1')).toBe(6);
    expect(requireRunningTotal(totals, 2, 'p1')).toBe(4);
    expect(requireRunningTotal(totals, 3, 'p1')).toBe(10);
  });

  it('skips unscored entries and handles partially-scored preview rounds', () => {
    const totals = buildRunningTotals([
      {
        number: 1,
        entries: [
          { playerId: 'p1', points: 6 },
          { playerId: 'p2', points: null },
        ],
      },
      {
        number: 2,
        entries: [
          { playerId: 'p1', points: null },
          { playerId: 'p2', points: 5 },
        ],
      },
    ]);

    expect(requireRunningTotal(totals, 1, 'p1')).toBe(6);
    expect(totals.get(1)?.has('p2')).toBe(false);
    expect(totals.get(2)?.has('p1')).toBe(false);
    expect(requireRunningTotal(totals, 2, 'p2')).toBe(5);
  });
});

describe('requireRunningTotal', () => {
  it('throws when asked for an unscored or missing entry', () => {
    const totals = buildRunningTotals([
      { number: 1, entries: [{ playerId: 'p1', points: null }] },
    ]);
    expect(() => requireRunningTotal(totals, 1, 'p1')).toThrow(
      'Missing running total for player p1 in round 1',
    );
  });
});

describe('formatAppliedPoints', () => {
  it('prefixes positive points with + and keeps negative and zero plain', () => {
    expect(formatAppliedPoints(6)).toBe('+6');
    expect(formatAppliedPoints(-1)).toBe('-1');
    expect(formatAppliedPoints(-2)).toBe('-2');
    expect(formatAppliedPoints(0)).toBe('0');
  });
});
