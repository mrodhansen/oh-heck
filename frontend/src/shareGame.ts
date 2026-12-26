import type { GameDetail } from './api';
import { gameLabel } from './components/gameLabel';
import { assignPlacesByTotal } from './offline/analytics';
import { getHandSize, scoreRound, TOTAL_ROUNDS } from './offline/rules';

type Results = Pick<GameDetail,
  'name' | 'playMode' | 'players' | 'standings' | 'rounds' | 'finishedAt' | 'startedAt' | 'createdAt'
>;

const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric',
});

function points(total: number) {
  return `${total} ${Math.abs(total) === 1 ? 'point' : 'points'}`;
}

export function gameScorecard(game: Results) {
  const players = new Map(game.players.map((player) => [player.id, player.name]));
  const ids = new Set(game.standings.map((s) => s.playerId));
  if (players.size < 2 || players.size !== game.players.length ||
    ids.size !== game.standings.length || ids.size !== players.size) {
    throw new Error('Missing game standings.');
  }
  const ordered = assignPlacesByTotal(game.standings.map((row) => ({ total: row.total, row })));
  if (ordered.some(({ place, row }) => place !== row.place)) {
    throw new Error('Places do not match the final scores.');
  }
  const rounds = [...game.rounds].sort((a, b) => a.number - b.number);
  if (rounds.length !== TOTAL_ROUNDS || rounds.some((round, i) => round.number !== i + 1)) {
    throw new Error('Missing game rounds.');
  }
  if (rounds.some((round) => round.entries.length !== players.size)) {
    throw new Error('Unexpected number of round results.');
  }
  const standings = ordered.map(({ row }) => {
    const { playerId, playerName, total, place, bidsMade, roundsPlayed } = row;
    if (!playerName.trim() || players.get(playerId) !== playerName) {
      throw new Error('Players do not match the standings.');
    }
    let score = 0;
    const hits = rounds.map((round) => {
      const entry = round.entries.find((e) => e.playerId === playerId);
      if (!entry || entry.bid == null || entry.tricksTaken == null || entry.points == null) {
        throw new Error('Missing round results.');
      }
      const { bid, tricksTaken, points } = entry;
      const size = getHandSize(round.number);
      if (round.handSize !== size || !Number.isInteger(bid) || bid < 0 || bid > size ||
        !Number.isInteger(tricksTaken) || tricksTaken < 0 || tricksTaken > size ||
        points !== scoreRound(bid, tricksTaken)) {
        throw new Error('Invalid round results.');
      }
      score += entry.points;
      return entry.bid === entry.tricksTaken;
    });
    if (score !== total || hits.length !== roundsPlayed || hits.filter(Boolean).length !== bidsMade) {
      throw new Error('Round results do not match the standings.');
    }
    return { playerName, total, place, bidsMade, roundsPlayed, hits };
  });

  const name = gameLabel(game).customName ?? 'Final scores';
  const date = dateFormat.format(new Date(game.finishedAt ?? game.startedAt ?? game.createdAt));
  const winners = standings.filter((s) => s.place === 1);
  const [first, second] = standings;
  const tied = winners.length > 1;
  const headline = winners.length > 2 ? `${winners.length} players` : winners.map((s) => s.playerName).join(' & ');
  const result = tied ? `${points(first.total)} each` : `${points(first.total)}  ·  Won by ${first.total - second.total}`;
  const scores = standings.map(
    (s) => `${s.place}. ${s.playerName}: ${points(s.total)}, ${s.bidsMade}/${s.roundsPlayed} bids made`,
  );
  const alt = `Oh Heck — ${name}, ${date}. ${tied ? 'Tied for first' : 'Winner'}: ${headline}. ${result}. ${scores.join('. ')}.`;
  return { name, date, tied, headline, result, standings, alt };
}

export type GameScorecard = ReturnType<typeof gameScorecard>;

export function gameLinkNotice(game: Pick<GameDetail, 'playMode' | 'notes' | 'prelimEditsLocked'>) {
  if (game.playMode === 'ONLINE') return null;
  const permissions: string[] = [];
  if (game.notes.length) permissions.push('view notes');
  if (!game.prelimEditsLocked) permissions.push('edit scores');
  return permissions.length ? `Anyone with the link can ${permissions.join(' and ')}.` : null;
}

type ShareDevice = { share?: Navigator['share']; canShare?: Navigator['canShare'] };

export function nativeGameShare(device: ShareDevice, file: File | null, url: string | null) {
  if (!device.share) return null;
  const link = url ? { title: 'Oh Heck — Final scores', url } : null;
  const image = file && { files: [file] };
  if (image && device.canShare?.(image)) {
    const both = link && { ...image, ...link };
    return { kind: 'image', data: image, withLink: both && device.canShare(both) ? both : null } as const;
  }
  if (link && (!device.canShare || device.canShare(link))) {
    return { kind: 'link', data: link } as const;
  }
  return null;
}
