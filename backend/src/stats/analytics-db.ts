import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, type SQLOutputValue } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import {
  type GameStatus,
  type PlayMode,
  type TournamentStage,
  type TournamentStatus,
  type TournamentTableStatus,
} from '@prisma/client';
import { accountDisplayName } from '../common/users';
import { assignPlacesByTotal } from '../games/analytics';
import { PrismaService } from '../prisma/prisma.service';
import { SqlValidationError, validateReadOnlySql } from './sql-guard';
import { gameIsHighTable } from './stats-aggregate';

const DEFAULT_MAX_ROWS = 100;
const MAX_COUNT_SCAN = 50_000;
const MAX_CELL_STRING_CHARS = 500;
const DEFAULT_SQL_TIMEOUT_MS = 1_500;

export type SqlCellValue = string | number | null;
export type SqlRow = Record<string, SqlCellValue>;

export type SqlQueryResult = {
  columns: string[];
  rows: SqlRow[];
  rowCount: number;
  truncated: boolean;
};

export type SchemaColumnInfo = {
  name: string;
  type: string;
  notNull: boolean;
  pk: boolean;
};

export type SchemaTableInfo = {
  table: string;
  rowCount: number;
  columns: SchemaColumnInfo[];
};

export type PlayerDirectoryEntry = {
  playerKey: string;
  displayName: string;
  tableNames: string[];
  isRegistered: boolean;
  completedGames: number;
  wins: number;
};

export type AnalyticsPlayerSnap = {
  id: string;
  name: string;
  createdAt: Date;
  userId: string | null;
  user: { id: string; firstName: string; lastName: string } | null;
};

export type AnalyticsGameSnap = {
  id: string;
  name: string | null;
  notes: unknown;
  status: GameStatus;
  playMode: PlayMode;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  playerCount: number;
  firstDealerSeat: number;
  superScorer: boolean;
  aiImport: boolean | null;
  isHighTable: boolean;
  tournamentTableId: string | null;
  tournamentTable: { isHighTable: boolean } | null;
  seats: {
    playerId: string;
    seatIndex: number;
    isHost: boolean;
    gone: boolean;
  }[];
  rounds: {
    id: string;
    number: number;
    handSize: number;
    dealerSeat: number;
    firstBidderSeat: number;
    forceBurn: boolean;
    trumpSuit: string | null;
    completedAt: Date | null;
    entries: {
      id: string;
      playerId: string;
      bid: number | null;
      tricksTaken: number | null;
      points: number | null;
      bidPosition: number | null;
      isDealer: boolean;
    }[];
  }[];
  tricks: {
    id: string;
    roundId: string;
    trickIndex: number;
    leadSeat: number;
    leadSuit: string;
    winnerSeat: number;
    winnerPlayerId: string | null;
    completedAt: Date;
    plays: {
      id: string;
      playOrder: number;
      seatIndex: number;
      playerId: string;
      cardSuit: string;
      cardRank: string;
      cardKey: string;
      followedSuit: boolean;
      playedTrump: boolean;
      playedAt: Date;
    }[];
  }[];
};

export type AnalyticsTournamentSnap = {
  id: string;
  name: string | null;
  status: TournamentStatus;
  targetPlayerCount: number;
  preferredTableSize: number;
  minTableSize: number;
  maxTableSize: number;
  highTableSize: number;
  createdAt: Date;
  seatedAt: Date | null;
  startedAt: Date | null;
  highTableAt: Date | null;
  finishedAt: Date | null;
  roster: {
    id: string;
    playerId: string;
    orderIndex: number;
    createdAt: Date;
  }[];
  tables: {
    id: string;
    tableNumber: number;
    stage: TournamentStage;
    isHighTable: boolean;
    status: TournamentTableStatus;
    dealerSeat: number;
    createdAt: Date;
    startedAt: Date | null;
    finishedAt: Date | null;
    seats: {
      id: string;
      playerId: string;
      seatIndex: number;
      sourceTableId: string | null;
      sourceTableNumber: number | null;
      sourcePlace: number | null;
      sourceScore: number | null;
      createdAt: Date;
    }[];
  }[];
};

export type AnalyticsSnapshotData = {
  players: AnalyticsPlayerSnap[];
  games: AnalyticsGameSnap[];
  tournaments: AnalyticsTournamentSnap[];
};

type ResolvedPlayer = {
  id: string;
  tableName: string;
  displayName: string;
  playerKey: string;
  isRegistered: number;
  createdAt: string;
};

function resolvePlayer(p: AnalyticsPlayerSnap): ResolvedPlayer {
  const trimmed = p.name.trim() || p.name;
  if (p.userId && p.user) {
    return {
      id: p.id,
      tableName: trimmed,
      displayName: accountDisplayName(p.user),
      playerKey: `user:${p.userId}`,
      isRegistered: 1,
      createdAt: p.createdAt.toISOString(),
    };
  }
  return {
    id: p.id,
    tableName: trimmed,
    displayName: trimmed,
    playerKey: `name:${trimmed.toLowerCase()}`,
    isRegistered: 0,
    createdAt: p.createdAt.toISOString(),
  };
}

function extractNoteTexts(notes: unknown): string[] {
  if (!Array.isArray(notes)) return [];
  const out: string[] = [];
  for (const item of notes) {
    if (typeof item === 'string') {
      const t = item.trim();
      if (t) out.push(t);
      continue;
    }
    if (item && typeof item === 'object' && 'text' in item) {
      const text = (item as { text: unknown }).text;
      if (typeof text === 'string') {
        const t = text.trim();
        if (t) out.push(t);
      }
    }
  }
  return out;
}

function isoOrNull(date: Date | null): string | null {
  return date ? date.toISOString() : null;
}

function boolInt(v: boolean): number {
  return v ? 1 : 0;
}

function nullableBoolInt(v: boolean | null): number | null {
  if (v === null) return null;
  return v ? 1 : 0;
}

function normalizeSqlValue(v: SQLOutputValue): SqlCellValue {
  if (v === null) return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    return v.length > MAX_CELL_STRING_CHARS
      ? `${v.slice(0, MAX_CELL_STRING_CHARS)}…`
      : v;
  }
  if (typeof v === 'bigint') {
    const num = Number(v);
    return Number.isSafeInteger(num) ? num : v.toString();
  }
  const s = Buffer.from(v).toString('utf8');
  return s.length > MAX_CELL_STRING_CHARS
    ? `${s.slice(0, MAX_CELL_STRING_CHARS)}…`
    : s;
}

function normalizeSqlRow(raw: Record<string, SQLOutputValue>): SqlRow {
  const out: SqlRow = {};
  for (const key of Object.keys(raw)) {
    out[key] = normalizeSqlValue(raw[key] ?? null);
  }
  return out;
}

function escapeSqlIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

const SCHEMA_DDL = `
CREATE TABLE games (
  id TEXT PRIMARY KEY,
  name TEXT,
  status TEXT NOT NULL,
  play_mode TEXT NOT NULL,
  created_at TEXT NOT NULL,
  game_date TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  player_count INTEGER NOT NULL,
  first_dealer_seat INTEGER NOT NULL,
  super_scorer INTEGER NOT NULL,
  ai_import INTEGER,
  is_high_table INTEGER NOT NULL,
  tournament_table_id TEXT,
  rounds_completed INTEGER NOT NULL,
  total_force_burns INTEGER NOT NULL
);

CREATE TABLE game_notes (
  game_id TEXT NOT NULL,
  note_index INTEGER NOT NULL,
  text TEXT NOT NULL
);

CREATE TABLE players (
  id TEXT PRIMARY KEY,
  table_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  player_key TEXT NOT NULL,
  is_registered INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE game_seats (
  game_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  player_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
  table_name TEXT NOT NULL,
  seat_index INTEGER NOT NULL,
  is_host INTEGER NOT NULL,
  gone INTEGER NOT NULL
);

CREATE TABLE rounds (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  round_number INTEGER NOT NULL,
  hand_size INTEGER NOT NULL,
  dealer_seat INTEGER NOT NULL,
  first_bidder_seat INTEGER NOT NULL,
  force_burn INTEGER NOT NULL,
  trump_suit TEXT,
  total_bids INTEGER,
  bid_delta INTEGER,
  completed_at TEXT
);

CREATE TABLE round_entries (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  round_id TEXT NOT NULL,
  round_number INTEGER NOT NULL,
  hand_size INTEGER NOT NULL,
  player_id TEXT NOT NULL,
  player_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
  table_name TEXT NOT NULL,
  seat_index INTEGER NOT NULL,
  bid INTEGER,
  tricks_taken INTEGER,
  points INTEGER,
  made_bid INTEGER,
  burned INTEGER,
  miss_by INTEGER,
  abs_miss INTEGER,
  is_nil_bid INTEGER,
  is_dealer INTEGER NOT NULL,
  is_force_burn INTEGER NOT NULL,
  bid_position INTEGER,
  running_score INTEGER,
  running_burns INTEGER
);

CREATE TABLE player_game_results (
  game_id TEXT NOT NULL,
  game_name TEXT,
  game_status TEXT NOT NULL,
  game_date TEXT NOT NULL,
  play_mode TEXT NOT NULL,
  is_high_table INTEGER NOT NULL,
  player_count INTEGER NOT NULL,
  player_id TEXT NOT NULL,
  player_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
  table_name TEXT NOT NULL,
  is_registered INTEGER NOT NULL,
  seat_index INTEGER NOT NULL,
  rounds_played INTEGER NOT NULL,
  total_points INTEGER NOT NULL,
  place INTEGER NOT NULL,
  won INTEGER NOT NULL,
  is_sole_winner INTEGER NOT NULL,
  podium INTEGER NOT NULL,
  bids_made INTEGER NOT NULL,
  burns INTEGER NOT NULL,
  overtrick_burns INTEGER NOT NULL,
  undertrick_burns INTEGER NOT NULL,
  points_lost_to_burns INTEGER NOT NULL,
  nil_bids INTEGER NOT NULL,
  nils_made INTEGER NOT NULL,
  force_burns INTEGER NOT NULL,
  perfect_game INTEGER NOT NULL,
  biggest_round INTEGER,
  worst_round INTEGER,
  points_behind_winner INTEGER NOT NULL
);

CREATE TABLE tricks (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  round_id TEXT NOT NULL,
  round_number INTEGER NOT NULL,
  trick_index INTEGER NOT NULL,
  lead_seat INTEGER NOT NULL,
  lead_suit TEXT NOT NULL,
  winner_seat INTEGER NOT NULL,
  winner_player_id TEXT,
  completed_at TEXT
);

CREATE TABLE trick_plays (
  id TEXT PRIMARY KEY,
  trick_id TEXT NOT NULL,
  game_id TEXT NOT NULL,
  round_number INTEGER NOT NULL,
  trick_index INTEGER NOT NULL,
  play_order INTEGER NOT NULL,
  seat_index INTEGER NOT NULL,
  player_id TEXT NOT NULL,
  card_suit TEXT NOT NULL,
  card_rank TEXT NOT NULL,
  card_key TEXT NOT NULL,
  followed_suit INTEGER NOT NULL,
  played_trump INTEGER NOT NULL,
  played_at TEXT
);

CREATE TABLE tournaments (
  id TEXT PRIMARY KEY,
  name TEXT,
  status TEXT NOT NULL,
  target_player_count INTEGER NOT NULL,
  preferred_table_size INTEGER NOT NULL,
  min_table_size INTEGER NOT NULL,
  max_table_size INTEGER NOT NULL,
  high_table_size INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  seated_at TEXT,
  started_at TEXT,
  high_table_at TEXT,
  finished_at TEXT
);

CREATE TABLE tournament_roster (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  player_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
  order_index INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE tournament_tables (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL,
  table_number INTEGER NOT NULL,
  stage TEXT NOT NULL,
  is_high_table INTEGER NOT NULL,
  status TEXT NOT NULL,
  dealer_seat INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);

CREATE TABLE tournament_table_seats (
  id TEXT PRIMARY KEY,
  table_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  player_key TEXT NOT NULL,
  display_name TEXT NOT NULL,
  seat_index INTEGER NOT NULL,
  source_table_id TEXT,
  source_table_number INTEGER,
  source_place INTEGER,
  source_score INTEGER,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_games_status ON games(status);
CREATE INDEX idx_game_notes_game_id ON game_notes(game_id);
CREATE INDEX idx_players_key ON players(player_key);
CREATE INDEX idx_game_seats_game_id ON game_seats(game_id);
CREATE INDEX idx_game_seats_player_key ON game_seats(player_key);
CREATE INDEX idx_rounds_game_id ON rounds(game_id, round_number);
CREATE INDEX idx_round_entries_game_round ON round_entries(game_id, round_number);
CREATE INDEX idx_round_entries_player_key ON round_entries(player_key);
CREATE INDEX idx_pgr_status_burns_won ON player_game_results(game_status, burns, won);
CREATE INDEX idx_pgr_player_key ON player_game_results(player_key);
CREATE INDEX idx_pgr_game_id ON player_game_results(game_id);
CREATE INDEX idx_tricks_game_round ON tricks(game_id, round_number);
CREATE INDEX idx_trick_plays_trick_id ON trick_plays(trick_id);
CREATE INDEX idx_trick_plays_player_id ON trick_plays(player_id);
CREATE INDEX idx_tournament_roster_tid ON tournament_roster(tournament_id);
CREATE INDEX idx_tournament_tables_tid ON tournament_tables(tournament_id);
CREATE INDEX idx_tournament_table_seats_tid ON tournament_table_seats(table_id);
`;

/**
 * Builds an isolated, sanitized SQLite analytics database file from Prisma read snapshots.
 * Never includes credentials, emails, usernames, auth sessions, or live tokens.
 */
export function buildAnalyticsSqliteFile(
  filePath: string,
  data: AnalyticsSnapshotData,
): void {
  const writer = new DatabaseSync(filePath);
  try {
    writer.exec('PRAGMA synchronous = OFF; PRAGMA journal_mode = MEMORY;');
    writer.exec('BEGIN IMMEDIATE;');
    writer.exec(SCHEMA_DDL);

    const playerById = new Map<string, ResolvedPlayer>();
    const insertPlayer = writer.prepare(
      'INSERT INTO players (id, table_name, display_name, player_key, is_registered, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    for (const p of data.players) {
      const resolved = resolvePlayer(p);
      playerById.set(p.id, resolved);
      insertPlayer.run(
        resolved.id,
        resolved.tableName,
        resolved.displayName,
        resolved.playerKey,
        resolved.isRegistered,
        resolved.createdAt,
      );
    }

    const fallbackPlayer = (playerId: string): ResolvedPlayer => ({
      id: playerId,
      tableName: playerId,
      displayName: playerId,
      playerKey: `id:${playerId}`,
      isRegistered: 0,
      createdAt: '',
    });

    const insertGame = writer.prepare(
      `INSERT INTO games (
        id, name, status, play_mode, created_at, game_date, started_at, finished_at,
        player_count, first_dealer_seat, super_scorer, ai_import, is_high_table,
        tournament_table_id, rounds_completed, total_force_burns
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertNote = writer.prepare(
      'INSERT INTO game_notes (game_id, note_index, text) VALUES (?, ?, ?)',
    );
    const insertSeat = writer.prepare(
      `INSERT INTO game_seats (
        game_id, player_id, player_key, display_name, table_name, seat_index, is_host, gone
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertRound = writer.prepare(
      `INSERT INTO rounds (
        id, game_id, round_number, hand_size, dealer_seat, first_bidder_seat,
        force_burn, trump_suit, total_bids, bid_delta, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertEntry = writer.prepare(
      `INSERT INTO round_entries (
        id, game_id, round_id, round_number, hand_size, player_id, player_key,
        display_name, table_name, seat_index, bid, tricks_taken, points,
        made_bid, burned, miss_by, abs_miss, is_nil_bid, is_dealer, is_force_burn,
        bid_position, running_score, running_burns
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertPgr = writer.prepare(
      `INSERT INTO player_game_results (
        game_id, game_name, game_status, game_date, play_mode, is_high_table, player_count,
        player_id, player_key, display_name, table_name, is_registered, seat_index,
        rounds_played, total_points, place, won, is_sole_winner, podium,
        bids_made, burns, overtrick_burns, undertrick_burns, points_lost_to_burns,
        nil_bids, nils_made, force_burns, perfect_game, biggest_round, worst_round,
        points_behind_winner
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertTrick = writer.prepare(
      `INSERT INTO tricks (
        id, game_id, round_id, round_number, trick_index, lead_seat, lead_suit,
        winner_seat, winner_player_id, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertTrickPlay = writer.prepare(
      `INSERT INTO trick_plays (
        id, trick_id, game_id, round_number, trick_index, play_order, seat_index,
        player_id, card_suit, card_rank, card_key, followed_suit, played_trump, played_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const game of data.games) {
      const sortedRounds = [...game.rounds].sort((a, b) => a.number - b.number);
      const sortedSeats = [...game.seats].sort((a, b) => a.seatIndex - b.seatIndex);
      const seatIndexByPlayer = new Map<string, number>();
      for (const s of sortedSeats) {
        seatIndexByPlayer.set(s.playerId, s.seatIndex);
      }
      const seatCount = sortedSeats.length || game.playerCount;
      const highTableInt = boolInt(gameIsHighTable(game));
      const gameDate = (game.finishedAt ?? game.createdAt)
        .toISOString()
        .slice(0, 10);

      let roundsCompleted = 0;
      let totalForceBurns = 0;
      const roundNumberById = new Map<string, number>();

      for (const r of sortedRounds) {
        roundNumberById.set(r.id, r.number);
        if (r.forceBurn) totalForceBurns += 1;
        if (
          r.entries.length > 0 &&
          r.entries.every(
            (e) =>
              e.bid !== null && e.tricksTaken !== null && e.points !== null,
          )
        ) {
          roundsCompleted += 1;
        }
      }

      insertGame.run(
        game.id,
        game.name,
        game.status,
        game.playMode,
        game.createdAt.toISOString(),
        gameDate,
        isoOrNull(game.startedAt),
        isoOrNull(game.finishedAt),
        seatCount,
        game.firstDealerSeat,
        boolInt(game.superScorer),
        nullableBoolInt(game.aiImport),
        highTableInt,
        game.tournamentTableId,
        roundsCompleted,
        totalForceBurns,
      );

      const noteTexts = extractNoteTexts(game.notes);
      for (let idx = 0; idx < noteTexts.length; idx++) {
        insertNote.run(game.id, idx, noteTexts[idx]!);
      }

      for (const seat of sortedSeats) {
        const pl = playerById.get(seat.playerId) ?? fallbackPlayer(seat.playerId);
        insertSeat.run(
          game.id,
          seat.playerId,
          pl.playerKey,
          pl.displayName,
          pl.tableName,
          seat.seatIndex,
          boolInt(seat.isHost),
          boolInt(seat.gone),
        );
      }

      const runningScoreByPlayer = new Map<string, number>();
      const runningBurnsByPlayer = new Map<string, number>();
      const statsByPlayer = new Map<
        string,
        {
          seatIndex: number;
          roundsPlayed: number;
          total: number;
          bidsMade: number;
          burns: number;
          overtrickBurns: number;
          undertrickBurns: number;
          pointsLostToBurns: number;
          nilBids: number;
          nilsMade: number;
          forceBurns: number;
          biggestRound: number | null;
          worstRound: number | null;
        }
      >();

      for (const seat of sortedSeats) {
        runningScoreByPlayer.set(seat.playerId, 0);
        runningBurnsByPlayer.set(seat.playerId, 0);
        statsByPlayer.set(seat.playerId, {
          seatIndex: seat.seatIndex,
          roundsPlayed: 0,
          total: 0,
          bidsMade: 0,
          burns: 0,
          overtrickBurns: 0,
          undertrickBurns: 0,
          pointsLostToBurns: 0,
          nilBids: 0,
          nilsMade: 0,
          forceBurns: 0,
          biggestRound: null,
          worstRound: null,
        });
      }

      for (const round of sortedRounds) {
        const allBidsPresent =
          round.entries.length > 0 &&
          round.entries.every((e) => e.bid !== null);
        const totalBids = allBidsPresent
          ? round.entries.reduce((sum, e) => sum + (e.bid ?? 0), 0)
          : null;
        const bidDelta = totalBids !== null ? totalBids - round.handSize : null;

        insertRound.run(
          round.id,
          game.id,
          round.number,
          round.handSize,
          round.dealerSeat,
          round.firstBidderSeat,
          boolInt(round.forceBurn),
          round.trumpSuit,
          totalBids,
          bidDelta,
          isoOrNull(round.completedAt),
        );

        for (const entry of round.entries) {
          const pl =
            playerById.get(entry.playerId) ?? fallbackPlayer(entry.playerId);
          const seatIndex = seatIndexByPlayer.get(entry.playerId) ?? 0;
          const isComplete =
            entry.bid !== null &&
            entry.tricksTaken !== null &&
            entry.points !== null;

          const madeBid = isComplete
            ? entry.bid === entry.tricksTaken
              ? 1
              : 0
            : null;
          const burned = isComplete
            ? entry.bid !== entry.tricksTaken
              ? 1
              : 0
            : null;
          const missBy = isComplete ? entry.tricksTaken! - entry.bid! : null;
          const absMiss = isComplete ? Math.abs(entry.tricksTaken! - entry.bid!) : null;
          const isNilBid = entry.bid !== null ? (entry.bid === 0 ? 1 : 0) : null;
          const isDealer = entry.isDealer || seatIndex === round.dealerSeat ? 1 : 0;
          const isForceBurn =
            round.forceBurn && seatIndex === round.dealerSeat ? 1 : 0;
          const bidPosition =
            entry.bidPosition ??
            (seatCount > 0
              ? (seatIndex - round.firstBidderSeat + seatCount) % seatCount
              : null);

          let runningScore: number | null = null;
          let runningBurns: number | null = null;

          if (isComplete) {
            const nextScore =
              (runningScoreByPlayer.get(entry.playerId) ?? 0) + entry.points!;
            const nextBurns =
              (runningBurnsByPlayer.get(entry.playerId) ?? 0) + (burned ?? 0);
            runningScoreByPlayer.set(entry.playerId, nextScore);
            runningBurnsByPlayer.set(entry.playerId, nextBurns);
            runningScore = nextScore;
            runningBurns = nextBurns;

            const agg = statsByPlayer.get(entry.playerId);
            if (agg) {
              agg.roundsPlayed += 1;
              agg.total += entry.points!;
              if (madeBid === 1) {
                agg.bidsMade += 1;
              } else {
                agg.burns += 1;
                if (missBy! > 0) agg.overtrickBurns += 1;
                else agg.undertrickBurns += 1;
                agg.pointsLostToBurns += absMiss!;
              }
              if (entry.bid === 0) {
                agg.nilBids += 1;
                if (entry.tricksTaken === 0) agg.nilsMade += 1;
              }
              if (isForceBurn === 1) {
                agg.forceBurns += 1;
              }
              agg.biggestRound =
                agg.biggestRound === null
                  ? entry.points!
                  : Math.max(agg.biggestRound, entry.points!);
              agg.worstRound =
                agg.worstRound === null
                  ? entry.points!
                  : Math.min(agg.worstRound, entry.points!);
            }
          }

          insertEntry.run(
            entry.id,
            game.id,
            round.id,
            round.number,
            round.handSize,
            entry.playerId,
            pl.playerKey,
            pl.displayName,
            pl.tableName,
            seatIndex,
            entry.bid,
            entry.tricksTaken,
            entry.points,
            madeBid,
            burned,
            missBy,
            absMiss,
            isNilBid,
            isDealer,
            isForceBurn,
            bidPosition,
            runningScore,
            runningBurns,
          );
        }
      }

      const totalsList = sortedSeats.map((seat) => {
        const agg = statsByPlayer.get(seat.playerId)!;
        return {
          playerId: seat.playerId,
          total: agg.total,
          agg,
        };
      });
      const ranked = assignPlacesByTotal(totalsList);
      const winnerCount = ranked.filter((r) => r.place === 1).length;
      const topScore = ranked.length > 0 ? ranked[0]!.total : 0;
      const isCompleted = game.status === 'COMPLETED';

      for (const r of ranked) {
        const pl = playerById.get(r.playerId) ?? fallbackPlayer(r.playerId);
        const won = isCompleted && r.place === 1 ? 1 : 0;
        const isSoleWinner = won === 1 && winnerCount === 1 ? 1 : 0;
        const podium = isCompleted && r.place <= 3 ? 1 : 0;
        const perfectGame =
          r.agg.roundsPlayed === 13 && r.agg.burns === 0 ? 1 : 0;
        const behind = topScore - r.total;

        insertPgr.run(
          game.id,
          game.name,
          game.status,
          gameDate,
          game.playMode,
          highTableInt,
          seatCount,
          r.playerId,
          pl.playerKey,
          pl.displayName,
          pl.tableName,
          pl.isRegistered,
          r.agg.seatIndex,
          r.agg.roundsPlayed,
          r.total,
          r.place,
          won,
          isSoleWinner,
          podium,
          r.agg.bidsMade,
          r.agg.burns,
          r.agg.overtrickBurns,
          r.agg.undertrickBurns,
          r.agg.pointsLostToBurns,
          r.agg.nilBids,
          r.agg.nilsMade,
          r.agg.forceBurns,
          perfectGame,
          r.agg.biggestRound,
          r.agg.worstRound,
          behind,
        );
      }

      for (const trick of game.tricks) {
        const roundNumber = roundNumberById.get(trick.roundId) ?? 0;
        insertTrick.run(
          trick.id,
          game.id,
          trick.roundId,
          roundNumber,
          trick.trickIndex,
          trick.leadSeat,
          trick.leadSuit,
          trick.winnerSeat,
          trick.winnerPlayerId,
          trick.completedAt.toISOString(),
        );
        for (const play of trick.plays) {
          insertTrickPlay.run(
            play.id,
            trick.id,
            game.id,
            roundNumber,
            trick.trickIndex,
            play.playOrder,
            play.seatIndex,
            play.playerId,
            play.cardSuit,
            play.cardRank,
            play.cardKey,
            boolInt(play.followedSuit),
            boolInt(play.playedTrump),
            play.playedAt.toISOString(),
          );
        }
      }
    }

    const insertTournament = writer.prepare(
      `INSERT INTO tournaments (
        id, name, status, target_player_count, preferred_table_size,
        min_table_size, max_table_size, high_table_size,
        created_at, seated_at, started_at, high_table_at, finished_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertRoster = writer.prepare(
      `INSERT INTO tournament_roster (
        id, tournament_id, player_id, player_key, display_name, order_index, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertTable = writer.prepare(
      `INSERT INTO tournament_tables (
        id, tournament_id, table_number, stage, is_high_table, status,
        dealer_seat, created_at, started_at, finished_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertTableSeat = writer.prepare(
      `INSERT INTO tournament_table_seats (
        id, table_id, player_id, player_key, display_name, seat_index,
        source_table_id, source_table_number, source_place, source_score, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const t of data.tournaments) {
      insertTournament.run(
        t.id,
        t.name,
        t.status,
        t.targetPlayerCount,
        t.preferredTableSize,
        t.minTableSize,
        t.maxTableSize,
        t.highTableSize,
        t.createdAt.toISOString(),
        isoOrNull(t.seatedAt),
        isoOrNull(t.startedAt),
        isoOrNull(t.highTableAt),
        isoOrNull(t.finishedAt),
      );
      for (const r of t.roster) {
        const pl = playerById.get(r.playerId) ?? fallbackPlayer(r.playerId);
        insertRoster.run(
          r.id,
          t.id,
          r.playerId,
          pl.playerKey,
          pl.displayName,
          r.orderIndex,
          r.createdAt.toISOString(),
        );
      }
      for (const tb of t.tables) {
        insertTable.run(
          tb.id,
          t.id,
          tb.tableNumber,
          tb.stage,
          boolInt(tb.isHighTable),
          tb.status,
          tb.dealerSeat,
          tb.createdAt.toISOString(),
          isoOrNull(tb.startedAt),
          isoOrNull(tb.finishedAt),
        );
        for (const s of tb.seats) {
          const pl = playerById.get(s.playerId) ?? fallbackPlayer(s.playerId);
          insertTableSeat.run(
            s.id,
            tb.id,
            s.playerId,
            pl.playerKey,
            pl.displayName,
            s.seatIndex,
            s.sourceTableId,
            s.sourceTableNumber,
            s.sourcePlace,
            s.sourceScore,
            s.createdAt.toISOString(),
          );
        }
      }
    }

    writer.exec('COMMIT;');
  } catch (err) {
    try {
      writer.exec('ROLLBACK;');
    } catch {
      /* ignore rollback error if not in transaction */
    }
    throw err;
  } finally {
    writer.close();
  }
}

const SQL_WORKER_CODE = `
const { parentPort, workerData } = require('node:worker_threads');
const { DatabaseSync } = require('node:sqlite');

const maxCell = workerData.maxCellChars;
function normVal(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    return v.length > maxCell ? v.slice(0, maxCell) + '…' : v;
  }
  if (typeof v === 'bigint') {
    const n = Number(v);
    return Number.isSafeInteger(n) ? n : v.toString();
  }
  const s = Buffer.from(v).toString('utf8');
  return s.length > maxCell ? s.slice(0, maxCell) + '…' : s;
}

const db = new DatabaseSync(workerData.filePath, {
  readOnly: true,
  allowExtension: false,
  enableDoubleQuotedStringLiterals: false,
});
try {
  db.exec('PRAGMA temp_store = MEMORY; PRAGMA cache_size = -4000;');
  const stmt = db.prepare(workerData.sql);
  const colMeta = stmt.columns();
  if (colMeta.length === 0) {
    parentPort.postMessage({ ok: false, error: 'Query must return columns' });
  } else {
    const columns = colMeta.map((c) => c.name);
    const rows = [];
    let totalCount = 0;
    for (const raw of stmt.iterate()) {
      totalCount += 1;
      if (rows.length < workerData.maxRows) {
        const obj = {};
        for (const k of Object.keys(raw)) {
          obj[k] = normVal(raw[k]);
        }
        rows.push(obj);
      }
      if (totalCount >= workerData.maxScan) break;
    }
    parentPort.postMessage({
      ok: true,
      columns,
      rows,
      rowCount: totalCount,
      truncated: totalCount > workerData.maxRows,
    });
  }
} catch (err) {
  parentPort.postMessage({
    ok: false,
    error: err && err.message ? String(err.message) : 'SQL query failed',
  });
} finally {
  db.close();
}
`;

export class ReadOnlyAnalyticsHandle {
  private readonly db: DatabaseSync;
  private readonly filePath: string;
  private closed = false;

  constructor(filePath: string) {
    this.filePath = filePath;
    this.db = new DatabaseSync(filePath, {
      readOnly: true,
      allowExtension: false,
      enableDoubleQuotedStringLiterals: false,
    });
  }

  runSql(rawSql: string, maxRows = DEFAULT_MAX_ROWS): SqlQueryResult {
    const cleanSql = validateReadOnlySql(rawSql);
    const stmt = this.db.prepare(cleanSql);
    const colMeta = stmt.columns();
    if (colMeta.length === 0) {
      throw new SqlValidationError('Query must return columns');
    }

    const limit = Math.max(1, Math.min(maxRows, 200));
    const rows: SqlRow[] = [];
    let totalCount = 0;

    for (const raw of stmt.iterate()) {
      totalCount += 1;
      if (rows.length < limit) {
        rows.push(normalizeSqlRow(raw));
      }
      if (totalCount >= MAX_COUNT_SCAN) {
        break;
      }
    }

    return {
      columns: colMeta.map((c) => c.name),
      rows,
      rowCount: totalCount,
      truncated: totalCount > limit,
    };
  }

  /**
   * Executes a validated read-only SQL query inside an isolated Worker thread
   * with strict heap limits and a hard wall-clock kill timeout so slow
   * cross-joins cannot freeze the NestJS event loop or OOM the container.
   */
  runSqlAsync(
    rawSql: string,
    maxRows = DEFAULT_MAX_ROWS,
    timeoutMs = DEFAULT_SQL_TIMEOUT_MS,
  ): Promise<SqlQueryResult> {
    if (this.closed) {
      return Promise.reject(new Error('Analytics handle is closed'));
    }
    let cleanSql: string;
    try {
      cleanSql = validateReadOnlySql(rawSql);
    } catch (err) {
      return Promise.reject(err);
    }
    const limit = Math.max(1, Math.min(maxRows, 200));

    return new Promise<SqlQueryResult>((resolve, reject) => {
      const worker = new Worker(SQL_WORKER_CODE, {
        eval: true,
        workerData: {
          filePath: this.filePath,
          sql: cleanSql,
          maxRows: limit,
          maxScan: MAX_COUNT_SCAN,
          maxCellChars: MAX_CELL_STRING_CHARS,
        },
        resourceLimits: {
          maxOldGenerationSizeMb: 48,
          maxYoungGenerationSizeMb: 16,
        },
      });

      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        void worker.terminate();
        reject(
          new Error(
            'SQL query timed out — add filters or simplify joins and try again',
          ),
        );
      }, timeoutMs);

      worker.on(
        'message',
        (
          msg:
            | ({ ok: true } & SqlQueryResult)
            | { ok: false; error: string },
        ) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          void worker.terminate();
          if (msg.ok) {
            resolve({
              columns: msg.columns,
              rows: msg.rows,
              rowCount: msg.rowCount,
              truncated: msg.truncated,
            });
          } else {
            reject(new Error(msg.error));
          }
        },
      );

      worker.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      });

      worker.on('exit', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(`SQL query worker exited unexpectedly (${code})`));
      });
    });
  }

  getSchema(tableName?: string): SchemaTableInfo[] {
    const tables = this.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all()
      .map((r) => String(r.name));

    const filter = tableName?.trim().toLowerCase();
    const matched = filter
      ? tables.filter((t) => t.toLowerCase() === filter)
      : tables;

    if (filter && matched.length === 0) {
      throw new Error(
        `Unknown table "${tableName}". Available tables: ${tables.join(', ')}`,
      );
    }

    return matched.map((table) => {
      const escaped = escapeSqlIdent(table);
      const cols = this.db.prepare(`PRAGMA table_info(${escaped})`).all();
      const countRow = this.db
        .prepare(`SELECT COUNT(*) AS n FROM ${escaped}`)
        .get();
      return {
        table,
        rowCount: Number(countRow?.n ?? 0),
        columns: cols.map((c) => ({
          name: String(c.name),
          type: String(c.type ?? ''),
          notNull: Number(c.notnull ?? 0) === 1,
          pk: Number(c.pk ?? 0) > 0,
        })),
      };
    });
  }

  getPlayerDirectory(search?: string): PlayerDirectoryEntry[] {
    const q = search?.trim().toLowerCase() ?? '';
    const like = `%${q}%`;
    const rows = this.db
      .prepare(
        `
        WITH base AS (
          SELECT
            p.player_key,
            MAX(p.display_name) AS display_name,
            GROUP_CONCAT(DISTINCT p.table_name) AS table_names,
            MAX(p.is_registered) AS is_registered
          FROM players p
          GROUP BY p.player_key
        ),
        perf AS (
          SELECT
            player_key,
            COUNT(*) AS completed_games,
            SUM(won) AS wins
          FROM player_game_results
          WHERE game_status = 'COMPLETED'
          GROUP BY player_key
        )
        SELECT
          b.player_key,
          b.display_name,
          b.table_names,
          b.is_registered,
          COALESCE(perf.completed_games, 0) AS completed_games,
          COALESCE(perf.wins, 0) AS wins
        FROM base b
        LEFT JOIN perf ON perf.player_key = b.player_key
        WHERE (? = '' OR LOWER(b.display_name) LIKE ? OR LOWER(b.table_names) LIKE ?)
        ORDER BY completed_games DESC, b.display_name ASC
        LIMIT 100
        `,
      )
      .all(q, like, like);

    return rows.map((r) => {
      const rawNames = String(r.table_names ?? '');
      const tableNames = rawNames
        ? rawNames
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
      return {
        playerKey: String(r.player_key),
        displayName: String(r.display_name),
        tableNames,
        isRegistered: Number(r.is_registered ?? 0) === 1,
        completedGames: Number(r.completed_games ?? 0),
        wins: Number(r.wins ?? 0),
      };
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}

type CachedSnapshot = {
  signature: string;
  filePath: string;
  handle: ReadOnlyAnalyticsHandle;
  refs: number;
  retired: boolean;
};

function safeUnlink(filePath: string): void {
  try {
    unlinkSync(filePath);
  } catch {
    /* already removed */
  }
}

@Injectable()
export class AnalyticsDbService implements OnModuleDestroy {
  private cached: CachedSnapshot | null = null;
  private building: Promise<CachedSnapshot> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async withHandle<T>(
    fn: (handle: ReadOnlyAnalyticsHandle) => Promise<T> | T,
  ): Promise<T> {
    const snap = await this.acquireSnapshot();
    try {
      return await fn(snap.handle);
    } finally {
      this.releaseSnapshot(snap);
    }
  }

  onModuleDestroy(): void {
    if (!this.cached) return;
    const snap = this.cached;
    this.cached = null;
    snap.retired = true;
    if (snap.refs === 0) {
      snap.handle.close();
      safeUnlink(snap.filePath);
    }
  }

  private async currentSignature(): Promise<string> {
    const [gameAgg, playerCount, userCount, tourneyAgg] = await Promise.all([
      this.prisma.game.aggregate({
        _count: { _all: true },
        _max: { updatedAt: true },
      }),
      this.prisma.player.count(),
      this.prisma.user.count(),
      this.prisma.tournament.aggregate({
        _count: { _all: true },
        _max: { updatedAt: true },
      }),
    ]);
    return [
      gameAgg._count._all,
      gameAgg._max.updatedAt?.toISOString() ?? 'none',
      playerCount,
      userCount,
      tourneyAgg._count._all,
      tourneyAgg._max.updatedAt?.toISOString() ?? 'none',
    ].join('|');
  }

  private async acquireSnapshot(): Promise<CachedSnapshot> {
    const signature = await this.currentSignature();
    if (this.cached && !this.cached.retired && this.cached.signature === signature) {
      this.cached.refs += 1;
      return this.cached;
    }

    if (!this.building) {
      this.building = this.rebuildSnapshot(signature).finally(() => {
        this.building = null;
      });
    }
    const snap = await this.building;
    snap.refs += 1;
    return snap;
  }

  private releaseSnapshot(snap: CachedSnapshot): void {
    snap.refs = Math.max(0, snap.refs - 1);
    if (snap.retired && snap.refs === 0) {
      snap.handle.close();
      safeUnlink(snap.filePath);
    }
  }

  private async rebuildSnapshot(signature: string): Promise<CachedSnapshot> {
    const data = await this.loadSanitizedData();
    const filePath = join(
      tmpdir(),
      `oh-heck-analytics-${process.pid}-${randomUUID()}.db`,
    );
    try {
      buildAnalyticsSqliteFile(filePath, data);
      const handle = new ReadOnlyAnalyticsHandle(filePath);
      const next: CachedSnapshot = {
        signature,
        filePath,
        handle,
        refs: 0,
        retired: false,
      };
      const prev = this.cached;
      this.cached = next;
      if (prev) {
        prev.retired = true;
        if (prev.refs === 0) {
          prev.handle.close();
          safeUnlink(prev.filePath);
        }
      }
      return next;
    } catch (err) {
      safeUnlink(filePath);
      throw err;
    }
  }

  private async loadSanitizedData(): Promise<AnalyticsSnapshotData> {
    const [players, games, tournaments] = await Promise.all([
      this.prisma.player.findMany({
        select: {
          id: true,
          name: true,
          createdAt: true,
          userId: true,
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
            },
          },
        },
      }),
      this.prisma.game.findMany({
        select: {
          id: true,
          name: true,
          notes: true,
          status: true,
          playMode: true,
          createdAt: true,
          startedAt: true,
          finishedAt: true,
          playerCount: true,
          firstDealerSeat: true,
          superScorer: true,
          aiImport: true,
          isHighTable: true,
          tournamentTableId: true,
          tournamentTable: { select: { isHighTable: true } },
          seats: {
            orderBy: { seatIndex: 'asc' },
            select: {
              playerId: true,
              seatIndex: true,
              isHost: true,
              gone: true,
            },
          },
          rounds: {
            orderBy: { number: 'asc' },
            select: {
              id: true,
              number: true,
              handSize: true,
              dealerSeat: true,
              firstBidderSeat: true,
              forceBurn: true,
              trumpSuit: true,
              completedAt: true,
              entries: {
                select: {
                  id: true,
                  playerId: true,
                  bid: true,
                  tricksTaken: true,
                  points: true,
                  bidPosition: true,
                  isDealer: true,
                },
              },
            },
          },
          tricks: {
            orderBy: { trickIndex: 'asc' },
            select: {
              id: true,
              roundId: true,
              trickIndex: true,
              leadSeat: true,
              leadSuit: true,
              winnerSeat: true,
              winnerPlayerId: true,
              completedAt: true,
              plays: {
                orderBy: { playOrder: 'asc' },
                select: {
                  id: true,
                  playOrder: true,
                  seatIndex: true,
                  playerId: true,
                  cardSuit: true,
                  cardRank: true,
                  cardKey: true,
                  followedSuit: true,
                  playedTrump: true,
                  playedAt: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.tournament.findMany({
        select: {
          id: true,
          name: true,
          status: true,
          targetPlayerCount: true,
          preferredTableSize: true,
          minTableSize: true,
          maxTableSize: true,
          highTableSize: true,
          createdAt: true,
          seatedAt: true,
          startedAt: true,
          highTableAt: true,
          finishedAt: true,
          roster: {
            orderBy: { orderIndex: 'asc' },
            select: {
              id: true,
              playerId: true,
              orderIndex: true,
              createdAt: true,
            },
          },
          tables: {
            orderBy: { tableNumber: 'asc' },
            select: {
              id: true,
              tableNumber: true,
              stage: true,
              isHighTable: true,
              status: true,
              dealerSeat: true,
              createdAt: true,
              startedAt: true,
              finishedAt: true,
              seats: {
                orderBy: { seatIndex: 'asc' },
                select: {
                  id: true,
                  playerId: true,
                  seatIndex: true,
                  sourceTableId: true,
                  sourceTableNumber: true,
                  sourcePlace: true,
                  sourceScore: true,
                  createdAt: true,
                },
              },
            },
          },
        },
      }),
    ]);

    return { players, games, tournaments };
  }
}
