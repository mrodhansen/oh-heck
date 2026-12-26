import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LiveView } from '../live/types';
import { LivePlayTable } from './LivePlayTable';

const players = [
  { id: 'a', name: 'Alex', seatIndex: 0, isHost: true, gone: false },
  { id: 'b', name: 'Blair', seatIndex: 1, isHost: false, gone: false },
];

const bidding: LiveView = {
  id: 'room', code: '1234', status: 'PLAYING', gameId: 'game', hostPlayerId: 'a',
  players, minPlayers: 2, maxPlayers: 7, goneCount: 0, canStart: false,
  me: { playerId: 'a', name: 'Alex', seatIndex: 0, isHost: true, gone: false },
  phase: 'bidding', roundNumber: 6, handSize: 2, dealerSeat: 0,
  trumpSuit: 'S', trumpCard: { r: 'K', s: 'S' }, forceBurn: false,
  bids: players.map(({ id, name, seatIndex }) => ({
    playerId: id, name, seatIndex, bid: seatIndex === 0 ? null : 2, tricksTaken: 0,
  })),
  bidderSeat: 0, isMyBidTurn: true, priorBidSum: 2, forbiddenLastBid: 0,
  turnSeat: null, isMyTurn: false, tricksPlayed: 0,
  hand: [{ key: 'TH', rank: 'T', suit: 'H' }, { key: 'AC', rank: 'A', suit: 'C' }],
  legalCardKeys: [],
  table: { plays: [], leadSuit: null, winnerSeat: null, complete: false },
};

const playing: LiveView = {
  ...bidding,
  phase: 'playing', isMyBidTurn: false, bidderSeat: null, forbiddenLastBid: null,
  bids: bidding.bids.map((row) => ({ ...row, bid: row.bid ?? 1 })),
  turnSeat: 0, isMyTurn: true, legalCardKeys: ['TH'],
  table: {
    ...bidding.table,
    leadSuit: 'H',
    plays: [{ seat: 1, playerId: 'b', card: { key: 'QH', rank: 'Q', suit: 'H' } }],
  },
};

function render(view: LiveView, connected = true) {
  return renderToStaticMarkup(
    <LivePlayTable
      view={view}
      connected={connected}
      warning={connected ? null : 'Offline'}
      busy={false}
      onBid={() => {}}
      onPlay={() => {}}
    />,
  );
}

describe('Online table', () => {
  it('shows the table, trump and hand while the dealer chooses a legal bid', () => {
    const html = render(bidding);
    expect(html).toContain('aria-label="Table"');
    expect(html).toContain('Blair');
    expect(html).toContain('aria-label="K of spades"');
    expect(html).toContain('aria-label="Your hand"');
    expect(html).toMatch(/<span[^>]*role="img"[^>]*aria-label="10 of hearts"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>0</);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Pick a bid</);
  });

  it('only offers the card that follows the lead suit', () => {
    const html = render(playing);
    expect(html).toContain('aria-label="Q of hearts"');
    expect(html).toMatch(/<button(?![^>]*disabled="")[^>]*aria-label="10 of hearts"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="A of clubs"/);
    expect(html).not.toContain('aria-label="Bid"');
  });

  it('keeps the hand visible offline and blocks both a legal play and a legal bid', () => {
    const html = render(playing, false);
    expect(html).toContain('Offline');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="10 of hearts"/);
    const first = {
      ...bidding, dealerSeat: 1, priorBidSum: 0, forbiddenLastBid: null,
      bids: bidding.bids.map((row) => ({ ...row, bid: null })),
    };
    expect(render(first)).toMatch(/<button(?![^>]*disabled="")[^>]*>Bid 0</);
    expect(render(first, false)).toMatch(/<button[^>]*disabled=""[^>]*>Bid 0</);
  });
});
