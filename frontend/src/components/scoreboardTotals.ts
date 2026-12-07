export type ScoredRoundLike = {
  number: number;
  entries: ReadonlyArray<{
    playerId: string;
    points: number | null;
  }>;
};

/**
 * Returns `roundNumber -> (playerId -> runningTotal)` walking rounds in
 * ascending `round.number` order. Entries with `points === null` are skipped
 * and do not receive a cell total.
 */
export function buildRunningTotals(
  rounds: ReadonlyArray<ScoredRoundLike>,
): Map<number, Map<string, number>> {
  const ordered = [...rounds].sort((a, b) => a.number - b.number);
  const running = new Map<string, number>();
  const byRound = new Map<number, Map<string, number>>();

  for (const round of ordered) {
    const row = new Map<string, number>();
    for (const entry of round.entries) {
      if (entry.points === null) continue;
      const next = (running.get(entry.playerId) ?? 0) + entry.points;
      running.set(entry.playerId, next);
      row.set(entry.playerId, next);
    }
    byRound.set(round.number, row);
  }

  return byRound;
}

export function requireRunningTotal(
  totalsByRound: ReadonlyMap<number, ReadonlyMap<string, number>>,
  roundNumber: number,
  playerId: string,
): number {
  const total = totalsByRound.get(roundNumber)?.get(playerId);
  if (total === undefined) {
    throw new Error(
      `Missing running total for player ${playerId} in round ${roundNumber}`,
    );
  }
  return total;
}

export function formatAppliedPoints(points: number): string {
  return points > 0 ? `+${points}` : `${points}`;
}
