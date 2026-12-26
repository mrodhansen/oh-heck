import type { StatsGame } from '../api';

export type GameSearch = {
  name: string;
  from: string;
  to: string;
  expanded: boolean;
  page: number;
};

export const emptyGameSearch: GameSearch = { name: '', from: '', to: '', expanded: false, page: 1 };

export function savedGameSearch(state: unknown): { search: GameSearch; showAll: boolean } | null {
  if (!state || typeof state !== 'object' || !('search' in state) || !('showAll' in state)) return null;
  const { search, showAll } = state;
  if (!search || typeof search !== 'object' || typeof showAll !== 'boolean') return null;
  if (!('name' in search) || typeof search.name !== 'string'
    || !('from' in search) || typeof search.from !== 'string'
    || !('to' in search) || typeof search.to !== 'string'
    || !('expanded' in search) || typeof search.expanded !== 'boolean'
    || !('page' in search) || typeof search.page !== 'number'
    || !Number.isSafeInteger(search.page) || search.page < 1) return null;
  const { name, from, to, expanded, page } = search;
  return { search: { name, from, to, expanded, page }, showAll };
}

/** Local calendar day (YYYY-MM-DD) for the date shown in the games list. */
export function gameListDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function filterStatsGames(
  games: StatsGame[],
  opts: Pick<GameSearch, 'name' | 'from' | 'to'>,
): StatsGame[] {
  const q = opts.name.trim().toLowerCase();
  const from = opts.from.trim();
  const to = opts.to.trim();

  return games.filter((g) => {
    if (q) {
      const hay = [g.name ?? '', g.winner ?? '', ...g.players]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    const key = gameListDateKey(g.finishedAt ?? g.createdAt);
    if (from && (!key || key < from)) return false;
    if (to && (!key || key > to)) return false;
    return true;
  });
}
