import { useState } from 'react';
import { UserRound } from 'lucide-react';
import type { LivePlayerPublic, LiveView } from '../live/types';
import { suitName } from '../live/cards';
import { Button, cn, Notice, Switch } from '../ui';
import { Pip } from './GameArt';
import { PlayingCard, tableCardSize } from './PlayingCard';
import { RoundHeader } from './RoundHeader';
import { TrickPicker } from './TrickPicker';

type Props = {
  view: LiveView;
  busy: boolean;
  connected: boolean;
  warning: string | null;
  onBid: (bid: number, forceBurn: boolean) => void;
  onPlay: (cardKey: string) => void;
};

export function LivePlayTable({ view, busy, connected, warning, onBid, onPlay }: Props) {
  const { handSize, roundNumber } = view;
  if (handSize === null || roundNumber === null) {
    return <Notice>Round details unavailable. Reopen the game to try again.</Notice>;
  }
  const bidding = view.phase === 'bidding';
  const trick = Math.min(handSize, view.tricksPlayed + (view.table.complete ? 0 : 1));
  const bids = view.bids.reduce((sum, player) => sum + (player.bid ?? 0), 0);
  const canPlay = view.phase === 'playing' && view.isMyTurn;
  return (
    <div className="@container-size/play flex min-h-0 flex-1 flex-col gap-2 px-1 md:gap-3 desktop:gap-5 phone-land:gap-1.5">
      <RoundHeader
        title={bidding ? 'Bidding' : `Trick ${trick}/${handSize}`}
        round={roundNumber}
        handSize={handSize}
        bids={bids}
        forceBurn={view.forceBurn}
        warning={warning}
      />
      <div className={cn(
        'flex min-h-0 flex-1 flex-col gap-2 md:gap-3 desktop:gap-6 landscape:grid landscape:grid-cols-live landscape:grid-rows-1 phone-land:gap-2 short:portrait:gap-1.5 portrait:overflow-y-auto',
        !bidding && 'phone-land:@max-md:grid-cols-wide-left',
      )}>
        <Table view={view} />
        <div className="flex min-h-0 min-w-0 shrink-0 flex-col gap-2 overflow-y-auto overscroll-contain px-1 pb-1 md:gap-3 board-lg:gap-5 landscape:justify-center-safe phone-land:gap-1 short:portrait:gap-1.5">
          {!view.isMyBidTurn && <TurnStatus view={view} />}
          {view.hand.length > 0 && (
            <div
              className={cn(
                'mx-auto flex w-full max-w-2xl shrink-0 items-center justify-center gap-1 py-1 small:gap-1.5 tablet:gap-2 phone-land:gap-1 portrait:short-play:py-0.5',
                'board-lg:landscape:max-w-84 board-lg:landscape:flex-wrap',
                bidding ? 'phone-land:py-0.5' : 'phone-land:max-md:max-w-50 phone-land:max-md:flex-wrap',
              )}
              role="group"
              aria-label="Your hand"
            >
              {view.hand.map((card) => (
                <PlayingCard
                  key={card.key}
                  card={card}
                  inPlay={!bidding}
                  disabled={busy || !connected || !view.legalCardKeys.includes(card.key)}
                  onClick={canPlay ? () => onPlay(card.key) : undefined}
                />
              ))}
            </div>
          )}
          {view.isMyBidTurn && (
            <LiveBid
              key={roundNumber}
              handSize={handSize}
              forbidden={view.forbiddenLastBid}
              busy={busy}
              connected={connected}
              onBid={onBid}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function LiveBid({ handSize, forbidden, busy, connected, onBid }: Pick<Props, 'busy' | 'connected' | 'onBid'> & {
  handSize: number;
  forbidden: number | null;
}) {
  const [bid, setBid] = useState(0);
  const [forceBurn, setForceBurn] = useState(false);
  return (
    <section className="mx-auto flex w-full max-w-lg shrink-0 flex-col gap-2 md:gap-3 phone-land:gap-1 short:portrait:gap-1.5">
      <h2 className="hidden text-center font-display text-2xl md:block portrait:hidden short:hidden">Your bid</h2>
      <TrickPicker label="Bid" value={bid} max={handSize} forbidden={forbidden} onChange={setBid} disabled={busy} />
      <div className="flex items-center gap-3 phone-land:gap-2">
        {forbidden !== null && <Switch label="Force burn" checked={forceBurn} onChange={setForceBurn} disabled={busy} />}
        <Button
          kind="primary"
          className="flex-1 whitespace-nowrap phone-land:max-md:px-2 phone-land:max-md:text-btn-sm"
          disabled={busy || !connected || bid === forbidden}
          onClick={() => onBid(bid, forceBurn && forbidden !== null)}
        >
          {busy ? 'Bidding…' : bid === forbidden ? 'Pick a bid' : `Bid ${bid}`}
        </Button>
      </div>
    </section>
  );
}

function TurnStatus({ view }: { view: LiveView }) {
  const winner = view.table.complete
    ? view.players.find((p) => p.seatIndex === view.table.winnerSeat)
    : null;
  const nextSeat = view.phase === 'bidding' ? view.bidderSeat : view.turnSeat;
  const next = view.players.find((p) => p.seatIndex === nextSeat);
  const status = next?.gone ? `Waiting for ${next.name} to rejoin`
    : winner ? (view.isMyTurn ? 'You won · Your lead' : `${winner.name} won and leads`)
      : view.isMyTurn ? (view.table.plays.length ? 'Your turn' : 'Your lead')
        : next ? `Waiting for ${next.name}` : 'Waiting for the next trick';
  return (
    <p role="status" className={cn(
      'shrink-0 truncate text-center text-btn font-medium board-lg:text-lg',
      view.isMyTurn || winner ? 'font-semibold text-accent' : 'text-grey-600',
    )} title={status}>
      {status}
    </p>
  );
}

function Table({ view }: { view: LiveView }) {
  // From your seat at the bottom right, play proceeds up the left and down the right.
  const count = view.players.length;
  const clockwise = Array.from({ length: count }, (_, i) => {
    const seat = (view.me.seatIndex + i + 1) % count;
    const player = view.players.find((p) => p.seatIndex === seat);
    if (!player) throw new Error(`Missing player at seat ${seat}`);
    return player;
  });
  const split = Math.floor(count / 2);
  const sides = [clockwise.slice(0, split).reverse(), clockwise.slice(split)];
  return (
    <section
      aria-label="Table"
      tabIndex={0}
      className="flex min-h-20 min-w-0 flex-1 justify-center gap-2 overflow-y-auto rounded-card bg-felt p-2.5 focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-gold max-small:gap-1.5 max-small:p-2 md:gap-4 md:p-5 board-lg:gap-6 board-lg:p-6 phone-land:gap-2 phone-land:p-2 short:portrait:p-2 phone-land:@max-md:gap-1 phone-land:@max-md:p-1 portrait:short-play:py-1.5"
    >
      {sides.map((players, side) => (
        <div
          key={side}
          className={cn(
            'flex min-h-min min-w-0 flex-1 flex-col justify-evenly gap-2 short:gap-1.5 portrait:short-play:gap-1',
            side === 1 && 'order-last',
          )}
        >
          {players.map((p) => <Seat key={p.id} player={p} view={view} right={side === 1} />)}
        </div>
      ))}
      <div className="flex shrink-0 flex-col items-center justify-center gap-1.5 self-center text-center">
        <span className="text-kicker font-medium text-mint board-lg:text-meta">Trump</span>
        {view.trumpCard ? (
          <PlayingCard compact card={{ rank: view.trumpCard.r, suit: view.trumpCard.s }} />
        ) : view.trumpSuit ? (
          <span className="rounded-lg bg-card-face p-2" role="img" aria-label={suitName[view.trumpSuit]}>
            <Pip suit={view.trumpSuit} className="size-6" />
          </span>
        ) : <span className="text-white">—</span>}
      </div>
    </section>
  );
}

function Seat({ player, view, right }: {
  player: LivePlayerPublic;
  view: LiveView;
  right: boolean;
}) {
  const me = player.id === view.me.playerId;
  const bidding = view.phase === 'bidding';
  const active = (bidding ? view.bidderSeat : view.turnSeat) === player.seatIndex && !view.table.complete;
  const won = view.table.complete && player.seatIndex === view.table.winnerSeat;
  const row = view.bids.find((b) => b.playerId === player.id);
  const play = view.table.plays.find((p) => p.seat === player.seatIndex);
  const label = me ? `${player.name} (you)` : player.name;
  const stats = player.gone ? 'Left' : bidding ? `Bid ${row?.bid ?? '–'}` : `${row?.tricksTaken ?? '–'}/${row?.bid ?? '–'}`;
  return (
    <div className={cn('flex min-w-0 items-center gap-1.5 board-lg:gap-4', right && 'flex-row-reverse')}>
      <div className={cn(
        'flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-btn border px-1 py-1 text-center leading-tight board-lg:min-h-20 board-lg:gap-1 board-lg:px-3 phone-land:min-h-10 phone-land:py-0.5 short:portrait:min-h-10 short:portrait:py-0.5',
        bidding && 'short-portrait:min-h-6 short-portrait:flex-row short-portrait:gap-1',
        player.gone ? 'border-dashed border-mint-line text-mint'
          : active || won ? 'border-gold bg-parchment text-grey-900 forced-colors:outline-2 forced-colors:-outline-offset-3'
            : me ? 'border-mint-line bg-mint text-accent-hover' : 'border-white/20 bg-white/10 text-white',
      )}>
        <span className="@container flex w-full min-w-0 items-center justify-center gap-1 text-meta font-650 board-lg:text-lg phone-land:text-kicker short-portrait:text-kicker" title={label}>
          {me && <UserRound size={14} aria-hidden className="shrink-0 @max-seat-name:hidden" />}
          {me && <span aria-hidden className="hidden @max-seat-name:inline">You</span>}
          <span className={cn('min-w-0 truncate', me && '@max-seat-name:sr-only')}>
            {player.name}{me && <span className="sr-only"> (you)</span>}
          </span>
        </span>
        <span className="shrink-0 text-kicker font-medium whitespace-nowrap tabular-nums board-lg:text-meta">
          {!player.gone && !bidding && <span className="sr-only board-lg:not-sr-only">Tricks </span>}
          {stats}
        </span>
      </div>
      {!bidding && (play ? (
        <div className={cn('flex shrink-0', won && 'rounded-md ring-2 ring-gold ring-offset-2 ring-offset-felt')}>
          <PlayingCard compact card={play.card} />
        </div>
      ) : (
        <span className={cn(tableCardSize, 'shrink-0 border border-dashed border-mint/35 bg-white/5')} aria-hidden />
      ))}
    </div>
  );
}
