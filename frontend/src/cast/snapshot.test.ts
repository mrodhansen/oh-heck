import { describe, expect, it } from 'vitest';
import type { GameDetail, RoundDetail, Standing } from '../api';
import {
  assertCastMessageSize,
  CAST_APP_ID,
  getCastAppId,
  isCastUserCancel,
  toCastBoardMessage,
} from './snapshot';

function standing(
  partial: Partial<Standing> & Pick<Standing, 'playerId'>,
): Standing {
  return {
    playerName: partial.playerName ?? 'P',
    seatIndex: partial.seatIndex ?? 0,
    total: partial.total ?? 0,
    place: partial.place ?? 1,
    roundsPlayed: 0,
    bidsMade: 0,
    ...partial,
  };
}

function round(
  partial: Partial<RoundDetail> & Pick<RoundDetail, 'id' | 'number' | 'handSize'>,
): RoundDetail {
  return {
    dealerSeat: 0,
    firstBidderSeat: 1,
    forceBurn: false,
    dealerPlayerId: undefined,
    firstBidderPlayerId: undefined,
    bidOrderSeats: [],
    bidOrderPlayerIds: [],
    bidSum: null,
    bidDeficit: null,
    forbiddenLastBid: null,
    bidsCompletedAt: null,
    tricksCompletedAt: null,
    completedAt: null,
    editCount: 0,
    complete: false,
    entries: [],
    ...partial,
  };
}

function game(partial?: Partial<GameDetail>): GameDetail {
  return {
    id: 'g1',
    name: 'TV board demo',
    notes: [],
    status: 'PLAYING',
    phase: 'tricks',
    currentRound: 11,
    createdAt: '2026-08-21T18:00:00.000Z',
    startedAt: '2026-08-21T18:05:00.000Z',
    finishedAt: null,
    durationMs: null,
    playerCount: 2,
    firstDealerSeat: 0,
    winnerPlayerId: null,
    winnerScore: null,
    runnerUpScore: null,
    winMargin: null,
    totalForceBurns: 0,
    totalEdits: 0,
    players: [
      { id: 'p0', name: 'Ada', seatIndex: 0 },
      { id: 'p1', name: 'Bo', seatIndex: 1 },
    ],
    standings: [
      standing({ playerId: 'p0', playerName: 'Ada', place: 1, total: 8 }),
      standing({ playerId: 'p1', playerName: 'Bo', place: 2, total: 2 }),
    ],
    events: [],
    rounds: [
      round({
        id: 'r11',
        number: 11,
        handSize: 5,
        entries: [
          {
            playerId: 'p0',
            playerName: 'Ada',
            seatIndex: 0,
            bid: 1,
            tricksTaken: null,
            points: null,
            bidPosition: 0,
            isDealer: false,
            isFirstBidder: true,
            isLastBidder: false,
            runningBidBefore: null,
            made: null,
            trickDelta: null,
            absDelta: null,
            isNilBid: null,
            isNilMade: null,
            cumulativeScore: null,
            placeAfterRound: null,
            scoreBehindLeader: null,
          },
        ],
      }),
    ],
    ...partial,
  };
}

describe('toCastBoardMessage', () => {
  it('sends a slim board the TV can render', () => {
    const msg = toCastBoardMessage(game());
    expect(msg.type).toBe('board');
    expect(msg.name).toBe('TV board demo');
    expect(msg.statusLine).toBe('Round 11 · 5 cards · Scoring');
    expect(msg.standings[0]?.playerName).toBe('Ada');
    expect(msg.rounds[0]?.entries[0]?.bid).toBe(1);
  });

  it('accepts a normal-sized payload', () => {
    expect(() => assertCastMessageSize(toCastBoardMessage(game()))).not.toThrow();
  });

  it('does not send the online room code to a TV', () => {
    const live = game({ name: 'Live 5712', liveCode: '5712', playMode: 'ONLINE' });
    expect(toCastBoardMessage(live).name).toBe('Online game');
  });

  it('includes runningTotal across scored rounds and null for unscored rounds', () => {
    const baseEntry = {
      playerId: 'p0',
      playerName: 'Ada',
      seatIndex: 0,
      bidPosition: 0,
      isDealer: false,
      isFirstBidder: true,
      isLastBidder: false,
      runningBidBefore: null,
      made: null,
      trickDelta: null,
      absDelta: null,
      isNilBid: null,
      isNilMade: null,
      cumulativeScore: null,
      placeAfterRound: null,
      scoreBehindLeader: null,
    };
    const msg = toCastBoardMessage(
      game({
        currentRound: 3,
        rounds: [
          round({
            id: 'r1',
            number: 1,
            handSize: 7,
            complete: true,
            entries: [{ ...baseEntry, bid: 1, tricksTaken: 1, points: 6 }],
          }),
          round({
            id: 'r2',
            number: 2,
            handSize: 6,
            complete: true,
            entries: [{ ...baseEntry, bid: 2, tricksTaken: 1, points: -1 }],
          }),
          round({
            id: 'r3',
            number: 3,
            handSize: 5,
            complete: false,
            entries: [{ ...baseEntry, bid: 1, tricksTaken: null, points: null }],
          }),
        ],
      }),
    );

    expect(msg.rounds[0]?.entries[0]?.runningTotal).toBe(6);
    expect(msg.rounds[1]?.entries[0]?.runningTotal).toBe(5);
    expect(msg.rounds[2]?.entries[0]?.runningTotal).toBeNull();
  });
});

describe('getCastAppId', () => {
  it('uses the registered Custom Receiver id', () => {
    expect(CAST_APP_ID).toBe('D18AB8E0');
    expect(getCastAppId()).toBe('D18AB8E0');
  });
});

describe('isCastUserCancel', () => {
  it('treats cancel as dismissed', () => {
    expect(isCastUserCancel('cancel')).toBe(true);
    expect(isCastUserCancel({ code: 'cancel' })).toBe(true);
    expect(isCastUserCancel(new Error('boom'))).toBe(false);
  });
});
