import { isRed, rankLabel, suitName } from '../live/cards';
import type { LiveCard } from '../live/types';
import { cn } from '../ui';
import { Pip } from './GameArt';

export const tableCardSize =
  'h-12 w-8 rounded-md board-lg:h-20 board-lg:w-14 phone-land:h-10 phone-land:w-7 short-portrait:h-10 short-portrait:w-7';

type Props = {
  card: Pick<LiveCard, 'suit' | 'rank'>;
  compact?: boolean;
  inPlay?: boolean;
  disabled?: boolean;
  onClick?: () => void;
};

export function PlayingCard({ card, compact, inPlay, disabled, onClick }: Props) {
  const rank = rankLabel(card.rank);
  const label = `${rank} of ${suitName[card.suit]}`;
  const className = cn(
    'inline-flex min-w-0 flex-col items-center justify-center gap-0.5 border border-line-strong bg-card-face font-display leading-none font-semibold shadow-card select-none',
    compact
      ? cn(tableCardSize, 'shrink-0 text-base board-lg:text-2xl phone-land:text-sm short-portrait:text-sm')
      : cn(
        'h-17 max-w-14 flex-1 rounded-lg text-xl max-small:h-14 md:h-21 md:max-w-16 board-lg:h-25 board-lg:max-w-19 board-lg:gap-2 board-lg:rounded-btn board-lg:text-3xl board-lg:landscape:basis-1/5 short:portrait:h-13 phone-land:max-w-11 phone-land:text-lg phone-land:max-md:text-base',
        inPlay ? 'phone-land:h-14 phone-land:max-md:h-12 phone-land:max-md:basis-1/5' : 'phone-land:h-11',
      ),
    isRed(card.suit) ? 'text-danger' : 'text-grey-900',
    onClick && 'cursor-pointer transition enabled:hover:border-accent enabled:hover:shadow-active-turn disabled:cursor-not-allowed disabled:opacity-45 motion-safe:enabled:hover:-translate-y-0.5',
  );
  const face = (
    <>
      <span>{rank}</span>
      <Pip suit={card.suit} className={compact
        ? 'size-4 board-lg:size-6 phone-land:size-3.5 short-portrait:size-3.5'
        : 'size-5 board-lg:size-8 phone-land:max-md:size-4'} />
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={className} onClick={onClick} disabled={disabled} aria-label={label}>
        {face}
      </button>
    );
  }
  return <span className={className} role="img" aria-label={label}>{face}</span>;
}
