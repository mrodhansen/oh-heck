import type { CardJson } from '../types/cards';
import { TOTAL_ROUNDS } from '../offline/rules';
import { rankLabel, suitName } from '../live/cards';
import { cn, phaseTitle, StatusBadge } from '../ui';
import { Pip } from './GameArt';

type Props = {
  title: string;
  round: number;
  handSize: number;
  trump?: CardJson | null;
  bids?: number;
  forceBurn?: boolean;
  warning?: string | null;
};

export function RoundHeader({ title, round, handSize, trump, bids, forceBurn, warning }: Props) {
  const secondary = warning ? (forceBurn ? 'phone-land:max-md:sr-only' : 'phone-land:@max-lg:sr-only') : undefined;
  return (
    <header className="@container flex shrink-0 flex-col gap-3 short:gap-1.5">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <h1 className={phaseTitle}>{title}</h1>
        <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-label font-medium tabular-nums text-grey-600 tablet:gap-x-3 tablet:text-base phone-land:text-meta portrait:short-play:text-kicker">
          <div className={cn('contents', warning && 'short-portrait:block short-portrait:sr-only')}>
            <span className="font-650 text-accent">Round {round}/{TOTAL_ROUNDS}</span>
            <span className={secondary}>{handSize} {handSize === 1 ? 'card' : 'cards'}</span>
            {trump && (
              <span className="inline-flex items-center gap-1 text-ink" role="img" aria-label={`Trump: ${rankLabel(trump.r)} of ${suitName[trump.s]}`}>
                {rankLabel(trump.r)}<Pip suit={trump.s} className="size-4" />
              </span>
            )}
            {bids != null && <span className={secondary}>Bids: {bids}</span>}
            {forceBurn && <span className={cn('text-warn', warning && 'phone-land:@max-md:sr-only')}>Force burn</span>}
          </div>
          {warning && <span className="flex" role="status"><StatusBadge tone="warning">{warning}</StatusBadge></span>}
        </div>
      </div>
      <div className="flex gap-1 phone-land:hidden short-play:hidden" aria-hidden>
        {Array.from({ length: TOTAL_ROUNDS }, (_, index) => (
          <span
            key={index}
            className={cn(
              'h-1 flex-1 rounded-full',
              index + 1 <= round ? 'bg-accent' : 'bg-sand-200',
            )}
          />
        ))}
      </div>
    </header>
  );
}
