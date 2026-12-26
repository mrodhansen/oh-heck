import { ArrowRight } from 'lucide-react';
import { Button, cn, panel, playLayout, turnLayout } from '../ui';
import { RoundHeader } from './RoundHeader';
import { Pip } from './GameArt';

export function BidReadyScreen({
  roundNumber, handSize, firstPlayName, forceBurn, bids, onGoToScoring,
}: {
  roundNumber: number;
  handSize: number;
  firstPlayName: string;
  forceBurn: boolean;
  bids: { id: string; name: string; bid: number; last: boolean }[];
  onGoToScoring: () => void;
}) {
  return (
    <div className={playLayout}>
      <RoundHeader title="Bids locked" round={roundNumber} handSize={handSize} forceBurn={forceBurn} />
      <div className={turnLayout}>
        <div
          tabIndex={0}
          role="region"
          aria-label="Player bids"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ol className={cn(panel, 'px-4')}>
            {bids.map((player) => (
              <li key={player.id} className="flex items-center gap-3 border-b border-line py-3 last:border-0 phone-land:py-1.5">
                <span className="min-w-0 flex-1 truncate font-semibold">{player.name}</span>
                {player.last && <span className="text-kicker text-muted">Dealer</span>}
                <span className="font-display text-xl font-semibold tabular-nums">{player.bid}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="flex min-w-0 flex-col gap-3 overflow-auto p-1">
          <div className="flex items-center justify-center gap-3 rounded-card bg-mint p-5 desktop:p-8 phone-land:p-3">
            <Pip suit="S" className="size-6 shrink-0" />
            <p className="flex min-w-0 gap-1.5 font-display text-2xl font-semibold tracking-tight text-accent-hover">
              <span className="truncate" title={firstPlayName}>{firstPlayName}</span> leads
            </p>
          </div>
          <Button block kind="primary" onClick={onGoToScoring}>
            Go to scoring <ArrowRight size={18} aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}
