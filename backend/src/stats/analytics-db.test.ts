import { randomUUID } from 'node:crypto';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildAnalyticsSqliteFile,
  ReadOnlyAnalyticsHandle,
  type AnalyticsSnapshotData,
} from './analytics-db';
import { SqlValidationError } from './sql-guard';

const HAND_SIZES = [7, 6, 5, 4, 3, 2, 1, 2, 3, 4, 5, 6, 7] as const;

function makeFixtureData(): AnalyticsSnapshotData {
  const createdAt = new Date('2026-07-19T18:00:00.000Z');
  const finishedAt = new Date('2026-07-19T19:00:00.000Z');

  // Game 1: Alice has 0 burns (perfect game, wins), Bob has 3 burns (2nd), Carol has 6 burns (3rd).
  const roundsG1 = HAND_SIZES.map((handSize, idx) => {
    const number = idx + 1;
    const bobBurns = idx < 3;
    const carolBurns = idx < 6;
    const aliceBid = 1;
    const aliceTricks = 1;
    const bobBid = bobBurns ? 2 : 0;
    const bobTricks = bobBurns ? 0 : 0;
    const carolBid = carolBurns ? 1 : 0;
    const carolTricks = carolBurns ? 0 : 0;
    return {
      id: `g1-r${number}`,
      number,
      handSize,
      dealerSeat: (2 + idx) % 3,
      firstBidderSeat: (3 + idx) % 3,
      forceBurn: number === 4,
      trumpSuit: 'H',
      completedAt: finishedAt,
      entries: [
        {
          id: `g1-r${number}-a`,
          playerId: 'p-alice',
          bid: aliceBid,
          tricksTaken: aliceTricks,
          points: 5 + aliceTricks,
          bidPosition: 0,
          isDealer: (2 + idx) % 3 === 0,
        },
        {
          id: `g1-r${number}-b`,
          playerId: 'p-bob',
          bid: bobBid,
          tricksTaken: bobTricks,
          points: bobBurns ? -2 : 5,
          bidPosition: 1,
          isDealer: (2 + idx) % 3 === 1,
        },
        {
          id: `g1-r${number}-c`,
          playerId: 'p-carol',
          bid: carolBid,
          tricksTaken: carolTricks,
          points: carolBurns ? -1 : 5,
          bidPosition: 2,
          isDealer: (2 + idx) % 3 === 2,
        },
      ],
    };
  });

  // Game 2 (IN_PROGRESS): should not count as COMPLETED
  const roundsG2 = [
    {
      id: 'g2-r1',
      number: 1,
      handSize: 7,
      dealerSeat: 1,
      firstBidderSeat: 0,
      forceBurn: false,
      trumpSuit: null,
      completedAt: null,
      entries: [
        {
          id: 'g2-r1-a',
          playerId: 'p-alice',
          bid: 2,
          tricksTaken: null,
          points: null,
          bidPosition: 0,
          isDealer: false,
        },
        {
          id: 'g2-r1-b',
          playerId: 'p-bob',
          bid: 3,
          tricksTaken: null,
          points: null,
          bidPosition: 1,
          isDealer: true,
        },
      ],
    },
  ];

  return {
    players: [
      {
        id: 'p-alice',
        name: 'Ali',
        createdAt,
        userId: 'u-alice',
        user: { id: 'u-alice', firstName: 'Alice', lastName: 'Smith' },
      },
      {
        id: 'p-bob',
        name: 'Bob',
        createdAt,
        userId: null,
        user: null,
      },
      {
        id: 'p-carol',
        name: 'Carol',
        createdAt,
        userId: null,
        user: null,
      },
    ],
    games: [
      {
        id: 'game-1',
        name: 'Reunion Night',
        notes: [
          {
            id: 'n1',
            text: 'Huge family scandal on round 4!',
            createdAt: createdAt.toISOString(),
            updatedAt: createdAt.toISOString(),
          },
        ],
        status: 'COMPLETED',
        playMode: 'IN_PERSON',
        createdAt,
        startedAt: createdAt,
        finishedAt,
        playerCount: 3,
        firstDealerSeat: 2,
        superScorer: false,
        aiImport: false,
        isHighTable: true,
        tournamentTableId: null,
        tournamentTable: null,
        seats: [
          { playerId: 'p-alice', seatIndex: 0, isHost: true, gone: false },
          { playerId: 'p-bob', seatIndex: 1, isHost: false, gone: false },
          { playerId: 'p-carol', seatIndex: 2, isHost: false, gone: false },
        ],
        rounds: roundsG1,
        tricks: [
          {
            id: 't1',
            roundId: 'g1-r1',
            trickIndex: 0,
            leadSeat: 0,
            leadSuit: 'S',
            winnerSeat: 0,
            winnerPlayerId: 'p-alice',
            completedAt: finishedAt,
            plays: [
              {
                id: 'tp1',
                playOrder: 0,
                seatIndex: 0,
                playerId: 'p-alice',
                cardSuit: 'S',
                cardRank: 'A',
                cardKey: 'AS',
                followedSuit: true,
                playedTrump: false,
                playedAt: finishedAt,
              },
            ],
          },
        ],
      },
      {
        id: 'game-2',
        name: 'In Progress Game',
        notes: [],
        status: 'BIDDING',
        playMode: 'ONLINE',
        createdAt,
        startedAt: createdAt,
        finishedAt: null,
        playerCount: 2,
        firstDealerSeat: 1,
        superScorer: false,
        aiImport: null,
        isHighTable: false,
        tournamentTableId: null,
        tournamentTable: null,
        seats: [
          { playerId: 'p-alice', seatIndex: 0, isHost: true, gone: false },
          { playerId: 'p-bob', seatIndex: 1, isHost: false, gone: false },
        ],
        rounds: roundsG2,
        tricks: [],
      },
    ],
    tournaments: [],
  };
}

describe('Analytics read-only SQLite snapshot', () => {
  const tempFiles: string[] = [];
  const handles: ReadOnlyAnalyticsHandle[] = [];

  afterEach(() => {
    for (const h of handles.splice(0)) h.close();
    for (const f of tempFiles.splice(0)) {
      try {
        unlinkSync(f);
      } catch {
        /* ignore */
      }
    }
  });

  function createHandle() {
    const filePath = join(
      tmpdir(),
      `oh-heck-analytics-test-${randomUUID()}.db`,
    );
    tempFiles.push(filePath);
    buildAnalyticsSqliteFile(filePath, makeFixtureData());
    const handle = new ReadOnlyAnalyticsHandle(filePath);
    handles.push(handle);
    return { filePath, handle };
  }

  it('answers complex analytical queries including burns vs win rate, window functions, and notes', () => {
    const { handle } = createHandle();

    const burnsRes = handle.runSql(`
      WITH stats AS (
        SELECT
          burns,
          COUNT(*) AS games,
          SUM(won) AS wins,
          ROUND(100.0 * SUM(won) / COUNT(*), 1) AS win_pct,
          MAX(perfect_game) AS had_perfect
        FROM player_game_results
        WHERE game_status = 'COMPLETED'
        GROUP BY burns
      )
      SELECT * FROM stats ORDER BY burns
    `);

    expect(burnsRes.truncated).toBe(false);
    expect(burnsRes.rows).toEqual([
      { burns: 0, games: 1, wins: 1, win_pct: 100, had_perfect: 1 },
      { burns: 3, games: 1, wins: 0, win_pct: 0, had_perfect: 0 },
      { burns: 6, games: 1, wins: 0, win_pct: 0, had_perfect: 0 },
    ]);

    const notesRes = handle.runSql(
      "SELECT g.name, gn.text FROM game_notes gn JOIN games g ON g.id = gn.game_id WHERE gn.text LIKE '%scandal%'",
    );
    expect(notesRes.rows).toEqual([
      { name: 'Reunion Night', text: 'Huge family scandal on round 4!' },
    ]);

    const dir = handle.getPlayerDirectory('ali');
    expect(dir).toEqual([
      {
        playerKey: 'user:u-alice',
        displayName: 'Alice Smith',
        tableNames: ['Ali'],
        isRegistered: true,
        completedGames: 1,
        wins: 1,
      },
    ]);
  });

  it('never includes secret tables or sensitive credential columns', () => {
    const { handle } = createHandle();
    const schema = handle.getSchema();
    const tableNames = schema.map((t) => t.table.toLowerCase());
    expect(tableNames).not.toContain('authsession');
    expect(tableNames).not.toContain('user');
    expect(tableNames).not.toContain('livesession');
    expect(tableNames).not.toContain('statschatthread');
    expect(tableNames).not.toContain('statschatmessage');
    expect(tableNames).not.toContain('aiusageevent');

    const allColumnNames = schema.flatMap((t) =>
      t.columns.map((c) => c.name.toLowerCase()),
    );
    expect(allColumnNames).not.toContain('passwordhash');
    expect(allColumnNames).not.toContain('password_hash');
    expect(allColumnNames).not.toContain('email');
    expect(allColumnNames).not.toContain('username');
    expect(allColumnNames).not.toContain('token');
  });

  it('blocks every write attempt at both the SQL guard and SQLite readOnly engine layers', () => {
    const { filePath, handle } = createHandle();

    for (const bad of [
      "INSERT INTO games (id) VALUES ('evil') RETURNING *",
      "UPDATE games SET name = 'hacked'",
      'DELETE FROM games',
      'DROP TABLE games',
      'PRAGMA query_only = OFF',
      "ATTACH DATABASE ':memory:' AS extra",
    ]) {
      expect(() => handle.runSql(bad)).toThrow(SqlValidationError);
    }

    // Even bypassing validateReadOnlySql directly against the readOnly DatabaseSync must fail hard
    const rawRo = new DatabaseSync(filePath, { readOnly: true });
    try {
      expect(() =>
        rawRo
          .prepare("DELETE FROM games WHERE id = 'game-1' RETURNING *")
          .all(),
      ).toThrow(/readonly/i);
    } finally {
      rawRo.close();
    }

    const verify = handle.runSql('SELECT COUNT(*) AS n FROM games');
    expect(verify.rows).toEqual([{ n: 2 }]);
  });

  it('runs queries in an isolated worker with cell truncation and hard timeout protection', async () => {
    const { handle } = createHandle();

    const ok = await handle.runSqlAsync(
      "SELECT printf('%0700d', 1) AS big_str, COUNT(*) AS n FROM games",
    );
    expect(ok.rows[0]?.n).toBe(2);
    expect(String(ok.rows[0]?.big_str).length).toBeLessThanOrEqual(501);

    // Multi-way Cartesian cross-join bomb must be terminated cleanly by the worker timeout
    const slowSql = `
      SELECT COUNT(*) AS n
      FROM round_entries a, round_entries b, round_entries c, round_entries d, round_entries e
    `;
    await expect(handle.runSqlAsync(slowSql, 10, 150)).rejects.toThrow(
      /timed out/i,
    );
  });
});
