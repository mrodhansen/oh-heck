import { describe, expect, it, vi } from 'vitest';
import { gameExportFilename } from './exportGameCsv';
import { scorecardLayout } from './gameShareImage';
import { createLocalGame, localSetBids, localSetTricks } from './offline/localEngine';
import { createGameNote } from './offline/notes';
import { gameLinkNotice, gameScorecard, nativeGameShare } from './shareGame';

function playGame(names: string[], takeTricks = (_round: number) => 0) {
  let game = createLocalGame(names, 'Friday night');
  for (const round of game.rounds) {
    const bids = game.players.map(({ id }) => ({ playerId: id, bid: 0 }));
    const tricks = game.players.map(({ id, seatIndex }) => ({
      playerId: id,
      tricksTaken: seatIndex === takeTricks(round.number) ? round.handSize : 0,
    }));
    game = localSetBids(game, round.number, bids);
    game = localSetTricks(game, round.number, tricks);
  }
  return {
    ...game,
    createdAt: '2026-07-23T18:00:00',
    startedAt: '2026-07-23T19:00:00',
    finishedAt: '2026-07-24T00:15:00',
    notes: [createGameNote('Private note')],
  };
}

describe('Shared scorecard', () => {
  const game = playGame(['Alex', 'Bo', 'Cam']);

  it('uses tied ranks, skipped places and negative scores without reordering seats', () => {
    const card = gameScorecard(game);
    expect(card).toMatchObject({
      name: 'Friday night', date: 'Jul 24, 2026', headline: 'Bo & Cam', tied: true, result: '65 points each',
    });
    expect(card.standings.map(({ place, playerName, total }) => [place, playerName, total])).toEqual([
      [1, 'Bo', 65], [1, 'Cam', 65], [3, 'Alex', -55],
    ]);
    expect(game.standings.map((s) => s.playerName)).toEqual(['Alex', 'Bo', 'Cam']);
    expect(card.alt).toContain('Alex: -55 points, 0/13 bids made');
    expect(card.alt).not.toContain('Won by');
  });

  it('uses the actual winning margin and orders the marks by round, even with shuffled results', () => {
    const match = playGame(['Alex', 'Bo', 'Cam'], (round) => round === 2 || round === 5 ? 1 : 0);
    const rounds = [...match.rounds].reverse();
    const card = gameScorecard({ ...match, rounds });
    expect(card.headline).toBe('Cam');
    expect(card.result).toBe('65 points  ·  Won by 19');
    expect(card.standings[1]).toMatchObject({
      playerName: 'Bo', total: 46, bidsMade: 11,
      hits: [true, false, true, true, false, true, true, true, true, true, true, true, true],
    });
    expect(rounds[0].number).toBe(13);
  });

  it('identifies every winner even when the headline cannot list them all', () => {
    const card = gameScorecard(playGame(['A', 'B', 'C', 'D', 'E', 'F', 'G']));
    expect(card.headline).toBe('6 players');
    expect(card.standings.map((s) => s.place)).toEqual([1, 1, 1, 1, 1, 1, 7]);
    expect(card.alt).toContain('1. G: 65 points');
  });

  it('leaves out notes, identifiers and online room codes from the image, text and filename', () => {
    const online = { ...game, playMode: 'ONLINE' as const, name: 'Live 7402', liveCode: '7402' };
    const card = gameScorecard(online);
    expect(card.name).toBe('Online game');
    const content = JSON.stringify(card);
    for (const privateText of ['Private note', game.id, game.players[0].id, '7402']) {
      expect(content).not.toContain(privateText);
    }
    expect(gameExportFilename(online, 1, 'png')).toBe('oh-heck-2026-07-24-game-1.png');
  });

  it('omits automatic titles after a seat is claimed and uses the available game date', () => {
    const unnamed = { ...game, name: 'Alexander, Bo, Cam — Jul 23, 6:00 PM', finishedAt: null };
    expect(gameScorecard(unnamed)).toMatchObject({ name: 'Final scores', date: 'Jul 23, 2026' });
    expect(gameScorecard({ ...unnamed, startedAt: null, name: null }).name).toBe('Final scores');
    expect(gameScorecard({ ...game, name: ' Friday — Season 2026 ' }).name).toBe('Friday — Season 2026');
  });

  it('refuses to export an incomplete or contradictory result', () => {
    expect(() => gameScorecard({ ...game, standings: [] })).toThrow('Missing game standings');
    expect(() => gameScorecard({ ...game, rounds: game.rounds.slice(1) })).toThrow('Missing game rounds');
    expect(() => gameScorecard(createLocalGame(['Alex', 'Bo']))).toThrow('Missing round results');
    for (const change of [{ bidsMade: 1 }, { total: 0 }, { roundsPlayed: 12 }, { place: 1 }]) {
      const standings = game.standings.map((s, i) => i === 0 ? { ...s, ...change } : s);
      expect(() => gameScorecard({ ...game, standings })).toThrow('do not match');
    }
    const [alex, bo] = game.standings;
    expect(() => gameScorecard({ ...game, standings: [alex, bo, bo] })).toThrow('Missing game standings');
  });

  it('does not attribute results to a different player or accept duplicate scores', () => {
    const [alex, bo] = game.players;
    expect(() => gameScorecard({ ...game, players: [alex, bo, bo] })).toThrow('standings');
    const standings = game.standings.map((s) => s.playerId === alex.id ? { ...s, playerName: bo.name } : s);
    expect(() => gameScorecard({ ...game, standings })).toThrow('standings');
    const [first, ...rest] = game.rounds;
    const duplicate = { ...first, entries: [...first.entries, first.entries[0]] };
    expect(() => gameScorecard({ ...game, rounds: [duplicate, ...rest] })).toThrow('round results');
  });

  it('rejects incorrect individual hands even when the totals and bid counts still match', () => {
    const [first, second, ...other] = game.rounds;
    const withFirstScore = (round: typeof first, points: number) => ({
      ...round, entries: round.entries.map((entry, i) => i === 0 ? { ...entry, points } : entry),
    });
    const swapped = [withFirstScore(first, -6), withFirstScore(second, -7), ...other];
    expect(() => gameScorecard({ ...game, rounds: swapped })).toThrow('round results');
    const misplaced = first.entries.map((entry, i) => i === 0 ? { ...entry, bid: 1, tricksTaken: 8 } : entry);
    expect(() => gameScorecard({
      ...game, rounds: [{ ...first, entries: misplaced }, second, ...other],
    })).toThrow('round results');
  });

  it('warns about the permissions the game link actually grants', () => {
    expect(gameLinkNotice(game)).toBe('Anyone with the link can view notes and edit scores.');
    expect(gameLinkNotice({ ...game, notes: [] })).toBe('Anyone with the link can edit scores.');
    expect(gameLinkNotice({ ...game, prelimEditsLocked: true })).toBe('Anyone with the link can view notes.');
    expect(gameLinkNotice({ ...game, notes: [], prelimEditsLocked: true })).toBeNull();
    expect(gameLinkNotice({ ...game, playMode: 'ONLINE' })).toBeNull();
  });
});

describe('Exported standings', () => {
  it('lists every player once and steps down the first three places on every table size', () => {
    const names = ['Alex', 'Bo', 'Cam', 'Drew', 'Eli', 'Flo', 'Gus'];
    for (let count = 2; count <= names.length; count++) {
      const game = playGame(names.slice(0, count), (round) => Math.min(round, count - 1));
      const { standings } = gameScorecard(game);
      const { height, rows } = scorecardLayout(standings);
      expect(rows.map((row) => row.player)).toEqual(standings);
      expect(rows.map((row) => row.rank)).toEqual([
        ...Array.from({ length: count - 1 }, (_, i) => String(i + 1)), 'L',
      ]);
      expect(height).toBe(1080 + 90 * Math.max(count - 4, 0));
      for (let i = 1; i < rows.length; i++) {
        const previous = rows[i - 1];
        expect(rows[i].top).toBeGreaterThanOrEqual(previous.top + previous.height);
        if (i <= 3) {
          expect(rows[i].height).toBeLessThan(previous.height);
          expect(rows[i].nameSize).toBeLessThan(previous.nameSize);
        }
      }
      const last = rows[count - 1];
      expect(last.top + last.height).toBeLessThan(height);
    }
  });

  it('shares first place equally and keeps the skipped rank out of the image', () => {
    const game = playGame(['Alex', 'Bo', 'Cam', 'Drew'], (round) => round === 1 ? 1 : 0);
    const { rows } = scorecardLayout(gameScorecard(game).standings);
    expect(rows.map((row) => row.rank)).toEqual(['1', '1', '3', 'L']);
    expect(rows[0].height).toBe(rows[1].height);
    expect(rows[0].nameSize).toBe(rows[1].nameSize);
    expect(rows[1].nameSize).toBeGreaterThan(rows[2].nameSize);
  });

  it('marks everyone tied for last with L unless the whole table tied for first', () => {
    // These hands split the penalty for missing a zero bid evenly between two seats.
    const split = (round: number) => round <= 5 || round === 11 ? 0 : 1;
    const tiedLast = gameScorecard(playGame(['Alex', 'Bo', 'Cam'], split));
    const tiedFirst = gameScorecard(playGame(['Alex', 'Bo'], split));
    expect(scorecardLayout(tiedLast.standings).rows.map((row) => row.rank)).toEqual(['1', 'L', 'L']);
    expect(scorecardLayout(tiedFirst.standings).rows.map((row) => row.rank)).toEqual(['1', '1']);
  });
});

describe('Device sharing', () => {
  const file = new File(['image'], 'scores.png', { type: 'image/png' });
  const url = 'https://o-heck.com/games/game-id';
  const share = vi.fn();

  it('defaults to the image, with a separate opt-in for the link', () => {
    const result = nativeGameShare({ share, canShare: () => true }, file, url);
    expect(result?.data).toEqual({ files: [file] });
    expect(result).toMatchObject({ kind: 'image', withLink: { files: [file], url } });
    expect(share).not.toHaveBeenCalled();
  });

  it('only offers the image while changes are pending or combined sharing is unsupported', () => {
    const imageOnly = { kind: 'image', data: { files: [file] }, withLink: null };
    expect(nativeGameShare({ share, canShare: () => true }, file, null)).toEqual(imageOnly);
    expect(nativeGameShare({ share, canShare: (data) => !data?.url }, file, url)).toEqual(imageOnly);
  });

  it('checks files separately because devices may ignore unknown fields when testing a link', () => {
    const result = nativeGameShare({ share, canShare: (data) => !!data?.url }, file, url);
    expect(result).toMatchObject({ kind: 'link', data: { url } });
    expect(result?.data).not.toHaveProperty('files');
  });

  it('can still share the link if image preparation fails or file support cannot be checked', () => {
    expect(nativeGameShare({ share }, null, url)).toMatchObject({ kind: 'link', data: { url } });
    expect(nativeGameShare({ share }, file, url)?.data).not.toHaveProperty('files');
  });

  it('does not offer unsupported actions', () => {
    expect(nativeGameShare({}, file, url)).toBeNull();
    expect(nativeGameShare({ share }, file, null)).toBeNull();
    expect(nativeGameShare({ share, canShare: () => false }, file, url)).toBeNull();
    expect(nativeGameShare({ share, canShare: () => true }, null, null)).toBeNull();
  });
});
