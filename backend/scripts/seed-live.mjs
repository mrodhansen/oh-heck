#!/usr/bin/env node
/**
 * Local live tables in progress, with gone seats you can claim.
 *
 * Wipes previous "Live seed" tables, then inserts PLAYING sessions
 * with fixed codes 1001–1005. Does not touch family-log games, users,
 * or tournaments.
 *
 *   cd backend && npm run db:seed-live
 *
 * Join: Play → enter code → take a gone seat.
 */
import { randomBytes } from 'crypto';
import { config as loadEnv } from 'dotenv';
import {
  GameEventType,
  GameStatus,
  LiveSessionStatus,
  PlayMode,
  PrismaClient,
} from '@prisma/client';

loadEnv();

const prisma = new PrismaClient();

const TOTAL_ROUNDS = 13;
const HAND_SIZES = [7, 6, 5, 4, 3, 2, 1, 2, 3, 4, 5, 6, 7];
const SEED_PREFIX = 'Live seed';
const SUITS = ['C', 'D', 'H', 'S'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const RANK_VALUE = {
  2: 2,
  3: 3,
  4: 4,
  5: 5,
  6: 6,
  7: 7,
  8: 8,
  9: 9,
  T: 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
};

const TABLES = [
  {
    code: '1001',
    names: ['Riley', 'Quinn', 'Morgan', 'Casey', 'Jamie'],
    completedRounds: 6,
    phase: 'bidding',
    extraGone: 1,
  },
  {
    code: '1002',
    names: ['Avery', 'Blake', 'Drew', 'Ellis'],
    completedRounds: 6,
    phase: 'bidding',
    extraGone: 0,
  },
  {
    code: '1003',
    names: ['Finley', 'Harper', 'Indigo', 'Jules', 'Kai', 'Lane'],
    completedRounds: 3,
    phase: 'playing',
    extraGone: 1,
  },
  {
    code: '1004',
    names: ['Nicky', 'Oakley', 'Parker', 'Reese', 'Sage'],
    completedRounds: 6,
    phase: 'playing',
    extraGone: 1,
  },
  {
    code: '1005',
    names: ['Rowan', 'Skyler', 'Tatum', 'Wynn', 'Zion'],
    completedRounds: 0,
    phase: 'playing',
    extraGone: 1,
  },
];

function handSize(roundNumber) {
  const size = HAND_SIZES[roundNumber - 1];
  if (size == null) throw new Error(`No hand size for round ${roundNumber}`);
  return size;
}

function dealerSeat(roundNumber, playerCount) {
  return (playerCount - 1 + roundNumber - 1) % playerCount;
}

function bidOrderSeats(roundNumber, playerCount) {
  const dealer = dealerSeat(roundNumber, playerCount);
  const order = [];
  for (let i = 1; i <= playerCount; i++) {
    order.push((dealer + i) % playerCount);
  }
  return order;
}

function scoreRound(bid, tricksTaken) {
  if (bid === tricksTaken) return 5 + tricksTaken;
  return -Math.abs(bid - tricksTaken);
}

function forbiddenLastBid(priorSum, size) {
  const forbidden = size - priorSum;
  if (forbidden < 0 || forbidden > size) return null;
  return forbidden;
}

function newToken() {
  return randomBytes(24).toString('hex');
}

function cardKey(card) {
  return `${card.r}${card.s}`;
}

function makeDeck() {
  const deck = [];
  for (const s of SUITS) {
    for (const r of RANKS) {
      deck.push({ s, r });
    }
  }
  return deck;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomBytes(2).readUInt16BE(0) % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function sortHand(hand) {
  const suitOrder = { C: 0, D: 1, H: 2, S: 3 };
  return [...hand].sort((a, b) => {
    if (a.s !== b.s) return suitOrder[a.s] - suitOrder[b.s];
    return RANK_VALUE[a.r] - RANK_VALUE[b.r];
  });
}

function dealHands(playerCount, roundNumber) {
  const size = handSize(roundNumber);
  const dealer = dealerSeat(roundNumber, playerCount);
  const deck = shuffle(makeDeck());
  const hands = Array.from({ length: playerCount }, () => []);
  let cursor = 0;
  for (let c = 0; c < size; c++) {
    for (let s = 0; s < playerCount; s++) {
      const seat = (dealer + 1 + s) % playerCount;
      const card = deck[cursor++];
      if (!card) throw new Error('Deck exhausted while dealing');
      hands[seat].push(card);
    }
  }
  const trumpCard = deck[cursor];
  if (!trumpCard) throw new Error('No trump card left');
  return {
    hands: hands.map(sortHand),
    trumpCard,
    trumpSuit: trumpCard.s,
    dealerSeat: dealer,
    handSize: size,
    bidOrder: bidOrderSeats(roundNumber, playerCount),
  };
}

function pickBids(playerCount, size, roundNumber) {
  const order = bidOrderSeats(roundNumber, playerCount);
  const bids = Array.from({ length: playerCount }, () => 0);
  let running = 0;
  for (let i = 0; i < order.length; i++) {
    const seat = order[i];
    const isLast = i === order.length - 1;
    let bid = Math.min(size, (seat + size) % 3);
    if (isLast) {
      const forbidden = forbiddenLastBid(running, size);
      if (forbidden != null && bid === forbidden) {
        bid = null;
        for (let b = 0; b <= size; b++) {
          if (b !== forbidden) {
            bid = b;
            break;
          }
        }
        if (bid == null) throw new Error('No legal last bid');
      }
    }
    bids[seat] = bid;
    running += bid;
  }
  const lastSeat = order[order.length - 1];
  const prior = running - bids[lastSeat];
  const forbidden = forbiddenLastBid(prior, size);
  if (forbidden != null && bids[lastSeat] === forbidden) {
    throw new Error('Last bid equals hand size');
  }
  return bids;
}

function allocateTricks(playerCount, size, roundNumber) {
  const t = Array.from({ length: playerCount }, () => 0);
  for (let i = 0; i < size; i++) {
    t[(i + roundNumber) % playerCount] += 1;
  }
  const sum = t.reduce((a, b) => a + b, 0);
  if (sum !== size) throw new Error('Trick allocation does not match hand size');
  return t;
}

function legalPlays(hand, leadSuit) {
  if (leadSuit == null) return [...hand];
  const follow = hand.filter((c) => c.s === leadSuit);
  return follow.length > 0 ? follow : [...hand];
}

function beats(a, b, leadSuit, trump) {
  const aTrump = a.s === trump;
  const bTrump = b.s === trump;
  if (aTrump && !bTrump) return true;
  if (!aTrump && bTrump) return false;
  if (aTrump && bTrump) return RANK_VALUE[a.r] > RANK_VALUE[b.r];
  const aLead = a.s === leadSuit;
  const bLead = b.s === leadSuit;
  if (aLead && !bLead) return true;
  if (!aLead && bLead) return false;
  if (aLead && bLead) return RANK_VALUE[a.r] > RANK_VALUE[b.r];
  return false;
}

function winnerOfTrick(plays, leadSuit, trump) {
  if (plays.length === 0) throw new Error('Empty trick');
  let best = plays[0];
  for (let i = 1; i < plays.length; i++) {
    const p = plays[i];
    if (beats(p.card, best.card, leadSuit, trump)) best = p;
  }
  return best.seat;
}

function currentTrickJson(leadSeat, plays, players, trumpSuit) {
  const leadSuit = plays[0]?.card.s ?? null;
  return {
    leadSeat,
    plays: plays.map((p, playOrder) => {
      const player = players[p.seat];
      if (!player) throw new Error(`No player at seat ${p.seat}`);
      return {
        playOrder,
        seatIndex: p.seat,
        playerId: player.id,
        s: p.card.s,
        r: p.card.r,
        key: cardKey(p.card),
        followedSuit: playOrder === 0 || (leadSuit != null && p.card.s === leadSuit),
        playedTrump: p.card.s === trumpSuit,
      };
    }),
  };
}

function playOneCard(state, players) {
  const seat = state.turnSeat;
  if (seat == null || !state.currentTrick) {
    throw new Error('No one to play');
  }
  const hand = state.hands[seat];
  const leadSuit =
    state.currentTrick.plays.length === 0
      ? null
      : state.currentTrick.plays[0].card.s;
  const legal = legalPlays(hand, leadSuit);
  const card = legal[0];
  if (!card) throw new Error(`Seat ${seat} has no legal card`);
  const idx = hand.findIndex((c) => c.s === card.s && c.r === card.r);
  if (idx < 0) throw new Error('Legal card missing from hand');
  state.hands[seat] = [...hand.slice(0, idx), ...hand.slice(idx + 1)];
  state.currentTrick.plays.push({ seat, card });
  const n = players.length;
  if (state.currentTrick.plays.length < n) {
    state.turnSeat = (seat + 1) % n;
    return;
  }
  const resolvedLead = state.currentTrick.plays[0].card.s;
  const winnerSeat = winnerOfTrick(
    state.currentTrick.plays,
    resolvedLead,
    state.trumpSuit,
  );
  state.completedTricks.push({
    trickIndex: state.tricksPlayed,
    leadSeat: state.currentTrick.leadSeat,
    leadSuit: resolvedLead,
    winnerSeat,
    plays: state.currentTrick.plays.map((p) => ({ seat: p.seat, card: p.card })),
  });
  state.tricksTaken[winnerSeat] += 1;
  state.tricksPlayed += 1;
  if (state.tricksPlayed >= state.handSize) {
    throw new Error('Seed play completed the round — stop earlier');
  }
  state.currentTrick = { leadSeat: winnerSeat, plays: [] };
  state.turnSeat = winnerSeat;
}

function simulatePlay(dealt, players, hostSeat) {
  const n = players.length;
  const hands = dealt.hands.map((h) => [...h]);
  const leadSeat = dealt.bidOrder[0];
  const state = {
    hands,
    trumpSuit: dealt.trumpSuit,
    handSize: dealt.handSize,
    tricksTaken: Array.from({ length: n }, () => 0),
    tricksPlayed: 0,
    completedTricks: [],
    currentTrick: { leadSeat, plays: [] },
    turnSeat: leadSeat,
  };

  if (dealt.handSize === 1) {
    if (state.turnSeat === hostSeat) {
      playOneCard(state, players);
    }
    return state;
  }

  const stopAfter = Math.max(1, Math.floor(dealt.handSize / 2));
  let guard = 0;
  while (
    state.tricksPlayed < stopAfter ||
    state.turnSeat === hostSeat ||
    (state.currentTrick.plays.length === 0 && state.tricksPlayed === 0)
  ) {
    if (guard++ > 200) throw new Error('Play simulation did not settle');
    if (state.tricksPlayed >= dealt.handSize - 1 && state.currentTrick.plays.length > 0) {
      break;
    }
    playOneCard(state, players);
  }
  if (state.turnSeat === hostSeat) {
    throw new Error('Stopped on host turn');
  }
  return state;
}

async function resolvePlayer(name) {
  const rows = await prisma.player.findMany({
    where: { name },
    orderBy: { createdAt: 'asc' },
  });
  const unclaimed = rows.find((p) => !p.userId);
  if (unclaimed) return unclaimed;
  return prisma.player.create({ data: { name } });
}

async function wipePreviousSeeds() {
  const codes = TABLES.map((t) => t.code);
  const sessions = await prisma.liveSession.findMany({
    where: {
      OR: [
        { code: { in: codes } },
        { game: { name: { startsWith: SEED_PREFIX } } },
      ],
    },
    select: { id: true, gameId: true, code: true },
  });
  const gameIds = [
    ...new Set(sessions.map((s) => s.gameId).filter(Boolean)),
  ];
  const named = await prisma.game.findMany({
    where: { name: { startsWith: SEED_PREFIX } },
    select: { id: true },
  });
  for (const g of named) {
    if (!gameIds.includes(g.id)) gameIds.push(g.id);
  }

  if (sessions.length) {
    await prisma.liveSession.deleteMany({
      where: { id: { in: sessions.map((s) => s.id) } },
    });
  }
  if (gameIds.length) {
    await prisma.game.deleteMany({ where: { id: { in: gameIds } } });
  }
}

function roundMeta(roundNumber, playerCount, playerIds) {
  const dSeat = dealerSeat(roundNumber, playerCount);
  const order = bidOrderSeats(roundNumber, playerCount);
  const first = order[0];
  return {
    number: roundNumber,
    handSize: handSize(roundNumber),
    dealerSeat: dSeat,
    firstBidderSeat: first,
    dealerPlayerId: playerIds[dSeat],
    firstBidderPlayerId: playerIds[first],
    bidOrderSeats: order,
  };
}

function completedRoundData(roundNumber, playerCount, playerIds, createdAt) {
  const meta = roundMeta(roundNumber, playerCount, playerIds);
  const bids = pickBids(playerCount, meta.handSize, roundNumber);
  const tricks = allocateTricks(playerCount, meta.handSize, roundNumber);
  let running = 0;
  const runningBefore = [];
  for (const seat of meta.bidOrderSeats) {
    runningBefore[seat] = running;
    running += bids[seat];
  }
  const at = new Date(createdAt.getTime() + roundNumber * 3 * 60 * 1000);
  return {
    ...meta,
    forceBurn: false,
    bidsCompletedAt: at,
    tricksCompletedAt: at,
    completedAt: at,
    createdAt,
    updatedAt: at,
    entries: playerIds.map((playerId, seat) => {
      const bidPosition = meta.bidOrderSeats.indexOf(seat);
      const bid = bids[seat];
      const tricksTaken = tricks[seat];
      return {
        playerId,
        bidPosition,
        isDealer: seat === meta.dealerSeat,
        isFirstBidder: bidPosition === 0,
        isLastBidder: bidPosition === playerCount - 1,
        runningBidBefore: runningBefore[seat],
        bid,
        tricksTaken,
        points: scoreRound(bid, tricksTaken),
        createdAt,
        updatedAt: at,
      };
    }),
  };
}

async function insertTable(spec) {
  const n = spec.names.length;
  if (n < 2 || n > 7) throw new Error(`Bad player count ${n}`);
  if (spec.completedRounds < 0 || spec.completedRounds >= TOTAL_ROUNDS) {
    throw new Error(`completedRounds ${spec.completedRounds} out of range`);
  }
  const currentRound = spec.completedRounds + 1;
  const hostSeat = n - 1;
  const startedAt = new Date(Date.now() - 40 * 60 * 1000);
  const title = `${SEED_PREFIX} ${spec.code}`;

  const playerIds = [];
  for (const name of spec.names) {
    const player = await resolvePlayer(name);
    playerIds.push(player.id);
  }

  const firstDealerSeat = dealerSeat(1, n);
  const completed = [];
  for (let r = 1; r <= spec.completedRounds; r++) {
    completed.push(completedRoundData(r, n, playerIds, startedAt));
  }

  const openMeta = roundMeta(currentRound, n, playerIds);
  const dealt = dealHands(n, currentRound);
  if (dealt.dealerSeat !== openMeta.dealerSeat) {
    throw new Error('Dealer mismatch after deal');
  }

  const tokens = playerIds.map(() => newToken());
  const players = spec.names.map((name, seatIndex) => ({
    id: playerIds[seatIndex],
    name,
    seatIndex,
  }));

  let goneSeats;
  let currentBids = Array.from({ length: n }, () => null);
  let playState = null;
  let gameStatus;
  let bidsCompletedAt = null;

  if (spec.phase === 'bidding') {
    gameStatus = GameStatus.BIDDING;
    const order = openMeta.bidOrderSeats;
    const bids = pickBids(n, dealt.handSize, currentRound);
    let bidIndex = 0;
    while (bidIndex < order.length && order[bidIndex] === hostSeat) {
      currentBids[order[bidIndex]] = bids[order[bidIndex]];
      bidIndex += 1;
    }
    if (bidIndex >= order.length) {
      throw new Error('Host is the only bidder — cannot leave a gone turn');
    }
    const primaryGone = order[bidIndex];
    goneSeats = [primaryGone];
  } else if (spec.phase === 'playing') {
    gameStatus = GameStatus.PLAYING;
    currentBids = pickBids(n, dealt.handSize, currentRound);
    bidsCompletedAt = new Date(startedAt.getTime() + currentRound * 3 * 60 * 1000);
    playState = simulatePlay(dealt, players, hostSeat);
    goneSeats = [playState.turnSeat];
  } else {
    throw new Error(`Unknown phase ${spec.phase}`);
  }

  if (goneSeats[0] === hostSeat) {
    throw new Error('Primary gone seat is the host');
  }

  const extraCandidates = [];
  for (let seat = 0; seat < n; seat++) {
    if (seat === hostSeat) continue;
    if (goneSeats.includes(seat)) continue;
    extraCandidates.push(seat);
  }
  for (let i = 0; i < spec.extraGone; i++) {
    const seat = extraCandidates[i];
    if (seat == null) {
      throw new Error(`Not enough seats for extraGone=${spec.extraGone}`);
    }
    goneSeats.push(seat);
  }

  const goneSet = new Set(goneSeats);
  const now = new Date();

  let running = 0;
  const runningBefore = [];
  for (const seat of openMeta.bidOrderSeats) {
    runningBefore[seat] = running;
    running += currentBids[seat] ?? 0;
  }

  const openEntries = playerIds.map((playerId, seat) => {
    const bidPosition = openMeta.bidOrderSeats.indexOf(seat);
    const bid = currentBids[seat];
    return {
      playerId,
      bidPosition,
      isDealer: seat === openMeta.dealerSeat,
      isFirstBidder: bidPosition === 0,
      isLastBidder: bidPosition === n - 1,
      runningBidBefore: bid == null ? null : runningBefore[seat],
      bid,
      bidPlacedAt: bid == null ? null : now,
      tricksTaken: null,
      points: null,
      dealtHand: dealt.hands[seat],
      createdAt: startedAt,
      updatedAt: now,
    };
  });

  const currentTrick =
    playState && playState.currentTrick
      ? currentTrickJson(
          playState.currentTrick.leadSeat,
          playState.currentTrick.plays,
          players,
          dealt.trumpSuit,
        )
      : undefined;

  const game = await prisma.game.create({
    data: {
      name: title,
      status: gameStatus,
      playMode: PlayMode.ONLINE,
      createdAt: startedAt,
      updatedAt: now,
      startedAt,
      playerCount: n,
      firstDealerSeat,
      seats: {
        create: playerIds.map((playerId, seatIndex) => ({
          seatIndex,
          player: { connect: { id: playerId } },
          token: tokens[seatIndex],
          isHost: seatIndex === hostSeat,
          gone: goneSet.has(seatIndex),
        })),
      },
      rounds: {
        create: [
          ...completed.map((r) => ({
            number: r.number,
            handSize: r.handSize,
            dealerSeat: r.dealerSeat,
            firstBidderSeat: r.firstBidderSeat,
            dealerPlayerId: r.dealerPlayerId,
            firstBidderPlayerId: r.firstBidderPlayerId,
            bidOrderSeats: r.bidOrderSeats,
            forceBurn: r.forceBurn,
            bidsCompletedAt: r.bidsCompletedAt,
            tricksCompletedAt: r.tricksCompletedAt,
            completedAt: r.completedAt,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
            entries: { create: r.entries },
          })),
          {
            number: openMeta.number,
            handSize: openMeta.handSize,
            dealerSeat: openMeta.dealerSeat,
            firstBidderSeat: openMeta.firstBidderSeat,
            dealerPlayerId: openMeta.dealerPlayerId,
            firstBidderPlayerId: openMeta.firstBidderPlayerId,
            bidOrderSeats: openMeta.bidOrderSeats,
            trumpSuit: dealt.trumpSuit,
            trumpCard: dealt.trumpCard,
            dealtAt: now,
            bidsCompletedAt,
            currentTrick,
            createdAt: startedAt,
            updatedAt: now,
            entries: { create: openEntries },
          },
          ...Array.from({ length: TOTAL_ROUNDS - currentRound }, (_, i) => {
            const r = currentRound + 1 + i;
            const meta = roundMeta(r, n, playerIds);
            return {
              number: meta.number,
              handSize: meta.handSize,
              dealerSeat: meta.dealerSeat,
              firstBidderSeat: meta.firstBidderSeat,
              dealerPlayerId: meta.dealerPlayerId,
              firstBidderPlayerId: meta.firstBidderPlayerId,
              bidOrderSeats: meta.bidOrderSeats,
              createdAt: startedAt,
              entries: {
                create: playerIds.map((playerId, seat) => {
                  const bidPosition = meta.bidOrderSeats.indexOf(seat);
                  return {
                    playerId,
                    bidPosition,
                    isDealer: seat === meta.dealerSeat,
                    isFirstBidder: bidPosition === 0,
                    isLastBidder: bidPosition === n - 1,
                  };
                }),
              },
            };
          }),
        ],
      },
      events: {
        create: [
          {
            type: GameEventType.GAME_CREATED,
            payload: {
              name: title,
              playMode: PlayMode.ONLINE,
              playerCount: n,
              firstDealerSeat,
              playerNames: spec.names,
              playerIds,
            },
            createdAt: startedAt,
          },
          {
            type: GameEventType.GAME_STARTED_LIVE,
            payload: {
              code: spec.code,
              playerCount: n,
              seats: players,
            },
            createdAt: startedAt,
          },
          ...goneSeats.map((seat) => ({
            type: GameEventType.PLAYER_LEFT,
            playerId: playerIds[seat],
            payload: {
              name: spec.names[seat],
              seatIndex: seat,
              phase: 'playing',
              gone: true,
            },
            createdAt: now,
          })),
        ],
      },
    },
  });

  if (playState && playState.completedTricks.length > 0) {
    const openRound = await prisma.round.findUnique({
      where: { gameId_number: { gameId: game.id, number: currentRound } },
      select: { id: true },
    });
    if (!openRound) throw new Error(`Open round ${currentRound} missing`);
    for (const t of playState.completedTricks) {
      await prisma.trick.create({
        data: {
          gameId: game.id,
          roundId: openRound.id,
          trickIndex: t.trickIndex,
          leadSeat: t.leadSeat,
          leadSuit: t.leadSuit,
          winnerSeat: t.winnerSeat,
          winnerPlayerId: playerIds[t.winnerSeat],
          plays: {
            create: t.plays.map((p, playOrder) => ({
              playOrder,
              seatIndex: p.seat,
              playerId: playerIds[p.seat],
              cardSuit: p.card.s,
              cardRank: p.card.r,
              cardKey: cardKey(p.card),
              followedSuit: playOrder === 0 || p.card.s === t.leadSuit,
              playedTrump: p.card.s === dealt.trumpSuit,
            })),
          },
        },
      });
    }
  }

  const hostPlayerId = playerIds[hostSeat];
  const session = await prisma.liveSession.create({
    data: {
      code: spec.code,
      status: LiveSessionStatus.PLAYING,
      hostPlayerId,
      gameId: game.id,
      lobby: [],
      startedAt,
      createdAt: startedAt,
      updatedAt: now,
    },
  });

  const goneNames = goneSeats.map((seat) => spec.names[seat]);
  const turnName = spec.names[goneSeats[0]];
  return {
    code: spec.code,
    sessionId: session.id,
    phase: spec.phase,
    roundNumber: currentRound,
    handSize: dealt.handSize,
    players: spec.names,
    gone: goneNames,
    yourTurnAs: turnName,
    host: spec.names[hostSeat],
  };
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set');
  }
  console.log('Wiping previous live seed tables…');
  await wipePreviousSeeds();

  console.log('Inserting in-progress live tables…');
  const rows = [];
  for (const spec of TABLES) {
    const clash = await prisma.liveSession.findUnique({
      where: { code: spec.code },
      select: { id: true },
    });
    if (clash) {
      throw new Error(
        `Code ${spec.code} is already in use by session ${clash.id}`,
      );
    }
    rows.push(await insertTable(spec));
  }

  console.log('\nLive seed ready. Claim a gone seat with the code:\n');
  for (const row of rows) {
    console.log(
      `  ${row.code}  round ${row.roundNumber} (${row.handSize}-card)  ${row.phase}`,
    );
    console.log(`       table: ${row.players.join(', ')}  host ${row.host}`);
    console.log(`       gone:  ${row.gone.join(', ')}  (turn: ${row.yourTurnAs})`);
  }
  console.log('\n  Play → enter code → take a gone seat.');
  console.log('  /play/live?code=1001  (or 1002–1005)');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
