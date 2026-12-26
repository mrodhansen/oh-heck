import type { GameDetail, TournamentDetail } from '../api';
import type { CardJson } from '../types/cards';
import { localMarkTableFromGame } from './localTournament';

const DB_NAME = 'oh-heck';
const DB_VERSION = 2;
export const LAST_OPENED_GAME = 'lastOpenedGame';

export type BidItem = { playerId: string; bid: number };
export type TrickItem = { playerId: string; tricksTaken: number };

export type CreateGamePayload = {
  playerNames: string[];
  name?: string;
  id: string;
  playerIds: string[];
  playerUserIds?: (string | null)[];
  superScorer?: boolean;
};

export type SetBidsPayload = {
  gameId: string;
  roundNumber: number;
  bids: BidItem[];
  forceBurn: boolean;
};

export type SetTricksPayload = {
  gameId: string;
  roundNumber: number;
  tricks: TrickItem[];
};

export type UpdateRoundPayload = {
  gameId: string;
  roundNumber: number;
  bids: BidItem[];
  tricks: TrickItem[];
  forceBurn?: boolean;
};

export type SetSuperPlayPayload = {
  gameId: string;
  roundNumber: number;
  trumpCard: CardJson | null;
  plays: {
    playerId: string;
    card: CardJson;
  }[];
};

export type UpdateNotesPayload = {
  gameId: string;
  notes: {
    id: string;
    text: string;
    createdAt: string;
    updatedAt: string;
  }[];
};

export type CreateTournamentPayload = {
  id: string;
  targetPlayerCount: number;
  name?: string;
};

export type AddTournamentPlayerPayload = {
  tournamentId: string;
  name: string;
  id: string;
};

export type RemoveTournamentPlayerPayload = {
  tournamentId: string;
  playerId: string;
};

export type SeatTournamentPayload = {
  tournamentId: string;
  tables: {
    id: string;
    tableNumber: number;
    dealerSeat: number;
    seats: {
      id: string;
      tournamentPlayerId: string;
      seatIndex: number;
    }[];
  }[];
};

export type StartTournamentTablePayload = {
  tournamentId: string;
  tableId: string;
  gameId: string;
  playerIds: string[];
  superScorer?: boolean;
};

export type GameChange =
  | { type: 'createGame'; payload: CreateGamePayload }
  | { type: 'setBids'; payload: SetBidsPayload }
  | { type: 'setTricks'; payload: SetTricksPayload }
  | { type: 'updateRound'; payload: UpdateRoundPayload }
  | { type: 'updateNotes'; payload: UpdateNotesPayload }
  | { type: 'setSuperPlay'; payload: SetSuperPlayPayload };

export type TournamentChange =
  | { type: 'createTournament'; payload: CreateTournamentPayload }
  | { type: 'addTournamentPlayer'; payload: AddTournamentPlayerPayload }
  | { type: 'removeTournamentPlayer'; payload: RemoveTournamentPlayerPayload }
  | { type: 'seatTournament'; payload: SeatTournamentPayload };

type TableStart = { type: 'startTournamentTable'; payload: StartTournamentTablePayload };
export type OutboxOp = (GameChange | TournamentChange | TableStart) & { id: string; createdAt: string };

export type LocalChange =
  | { game: GameDetail; operation: GameChange }
  | { tournament: TournamentDetail; operation: TournamentChange }
  | { game: GameDetail; tournament: TournamentDetail; operation: TableStart };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv');
      }
      if (!db.objectStoreNames.contains('outbox')) {
        const store = db.createObjectStore('outbox', { keyPath: 'id' });
        store.createIndex('byCreated', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('games')) {
        db.createObjectStore('games', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('tournaments')) {
        db.createObjectStore('tournaments', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IDB open failed'));
  });
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let req: IDBRequest<T> | undefined;
    try {
      const result = fn(store);
      if (result) req = result;
    } catch (e) {
      reject(e);
      return;
    }
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error ?? new Error('IDB tx failed'));
    if (req) {
      req.onerror = () => reject(req!.error ?? new Error('IDB req failed'));
    }
  });
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readonly');
    const req = tx.objectStore('kv').get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  await withStore('kv', 'readwrite', (store) => store.put(value, key));
}

// Keep each table's progress in the same transaction as its scores. A single
// upload can include several tables belonging to the same tournament.
function putGames(tx: IDBTransaction, games: GameDetail[]) {
  const tournaments = new Set<string>();
  for (const game of games) {
    tx.objectStore('games').put(game);
    if (game.tournamentId) tournaments.add(game.tournamentId);
  }
  for (const id of tournaments) {
    const store = tx.objectStore('tournaments');
    const request = store.get(id);
    request.onsuccess = () => {
      let tournament: TournamentDetail | undefined = request.result;
      if (!tournament) return;
      for (const game of games) {
        if (game.tournamentId === id) tournament = localMarkTableFromGame(tournament, game);
      }
      store.put(tournament);
    };
  }
}

// A local result without its queued change would make an unsynced game look
// ready to share by link. Commit both or keep the previous result.
export async function outboxAdd(op: OutboxOp, records?: LocalChange): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['outbox', 'games', 'tournaments'], 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Could not save offline change'));
    const outbox = tx.objectStore('outbox');
    const last = outbox.index('byCreated').openCursor(null, 'prev');
    last.onsuccess = () => {
      try {
        const previous: OutboxOp | undefined = last.result?.value;
        // A play contains the full card history. Only replace consecutive plays:
        // the initial trump selection must reach the server before the bids.
        if (op.type === 'setSuperPlay' && previous?.type === 'setSuperPlay' &&
          previous.payload.gameId === op.payload.gameId && previous.payload.roundNumber === op.payload.roundNumber) {
          outbox.delete(previous.id);
        }
        // Equal clock ticks would sort by random operation ID, losing play order.
        const createdAt = previous && previous.createdAt >= op.createdAt
          ? new Date(Date.parse(previous.createdAt) + 1).toISOString()
          : op.createdAt;
        if (records && 'tournament' in records) tx.objectStore('tournaments').put(records.tournament);
        if (records && 'game' in records) putGames(tx, [records.game]);
        outbox.put({ ...op, createdAt });
      } catch (e) {
        tx.abort();
        reject(e);
      }
    };
  });
}

export async function outboxAll(): Promise<OutboxOp[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('outbox', 'readonly');
    const req = tx.objectStore('outbox').index('byCreated').getAll();
    req.onsuccess = () => resolve((req.result as OutboxOp[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function outboxCount(): Promise<number> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('outbox', 'readonly');
    const req = tx.objectStore('outbox').count();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getCachedGame<T>(id: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('games', 'readonly');
    const req = tx.objectStore('games').get(id);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllCachedGames<T>(): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('games', 'readonly');
    const req = tx.objectStore('games').getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export function pendingGameId(op: OutboxOp): string | null {
  if (op.type === 'createGame') return op.payload.id;
  return 'gameId' in op.payload ? op.payload.gameId : null;
}

export function pendingTournamentId(op: OutboxOp): string | null {
  if (op.type === 'createTournament') return op.payload.id;
  return 'tournamentId' in op.payload ? op.payload.tournamentId : null;
}

// Check the queue and save server results together. A failed final round or a
// newer edit in another tab must leave the complete local scorecard intact.
// Returns false when at least one server record had to be skipped.
export async function applyServerUpdates({
  confirmed = [], games = [], tournaments = [],
}: {
  confirmed?: readonly string[];
  games?: Iterable<GameDetail>;
  tournaments?: Iterable<TournamentDetail>;
}): Promise<boolean> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['outbox', 'games', 'tournaments'], 'readwrite');
    let savedAll = true;
    tx.oncomplete = () => resolve(savedAll);
    tx.onabort = () => reject(tx.error ?? new Error('Could not save synced scores'));
    const outbox = tx.objectStore('outbox');
    for (const id of confirmed) outbox.delete(id);
    const remaining = outbox.getAll();
    remaining.onsuccess = () => {
      const ops: OutboxOp[] = remaining.result;
      const pendingGames = new Set(ops.map(pendingGameId));
      const pendingTournaments = new Set(ops.map(pendingTournamentId));
      for (const tournament of tournaments) {
        if (pendingTournaments.has(tournament.id) ||
          tournament.tables.some((t) => t.gameId && pendingGames.has(t.gameId))) {
          savedAll = false;
          continue;
        }
        tx.objectStore('tournaments').put(tournament);
      }
      const current: GameDetail[] = [];
      for (const game of games) {
        if (pendingGames.has(game.id)) savedAll = false;
        else current.push(game);
      }
      putGames(tx, current);
    };
  });
}

export async function clearGameCache(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['outbox', 'games', 'kv'], 'readwrite');
    const request = tx.objectStore('outbox').getAll();
    request.onsuccess = () => {
      const ops: OutboxOp[] = request.result;
      const count = ops.filter((op) => pendingGameId(op) !== null).length;
      if (count) {
        tx.abort();
        reject(new Error(`Can't clear game cache while ${count} change${count === 1 ? ' is' : 's are'} waiting to sync`));
        return;
      }
      tx.objectStore('games').clear();
      tx.objectStore('kv').delete('gameList');
      tx.objectStore('kv').delete(LAST_OPENED_GAME);
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(tx.error ?? new Error('Failed to clear game cache'));
  });
}

export async function getCachedTournament<T>(
  id: string,
): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('tournaments', 'readonly');
    const req = tx.objectStore('tournaments').get(id);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllCachedTournaments<T>(): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('tournaments', 'readonly');
    const req = tx.objectStore('tournaments').getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}
