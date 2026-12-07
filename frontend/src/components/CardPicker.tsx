import { rankLabel, suitGlyph } from '../live/cards';
import { RANKS, SUITS, cardKey } from '../offline/superPlay';
import type { Rank, Suit } from '../types/cards';
import { cn } from '../ui';

type Props = {
  selectedRank: Rank | null;
  selectedSuit: Suit | null;
  usedKeys: ReadonlySet<string>;
  disabled?: boolean;
  onSelectRank: (rank: Rank) => void;
  onSelectSuit: (suit: Suit) => void;
};

const pickerBtn =
  'flex-1 min-h-11 min-w-0 cursor-pointer rounded-btn border font-display disabled:cursor-not-allowed disabled:opacity-35';

export function CardPicker({
  selectedRank,
  selectedSuit,
  usedKeys,
  disabled,
  onSelectRank,
  onSelectSuit,
}: Props) {
  return (
    <div className="flex flex-col gap-2">
      <div
        className="flex flex-nowrap gap-1.5 portrait:grid portrait:grid-cols-7"
        role="radiogroup"
        aria-label="Rank"
      >
        {RANKS.map((rank) => {
          const allUsed = SUITS.every((suit) =>
            usedKeys.has(cardKey({ s: suit, r: rank })),
          );
          return (
            <button
              key={rank}
              type="button"
              role="radio"
              aria-checked={selectedRank === rank}
              disabled={disabled || allUsed}
              className={cn(
                pickerBtn,
                'flex items-center justify-center py-1 text-btn-sm font-bold leading-tight text-grey-900 portrait:text-btn',
                selectedRank === rank
                  ? 'border-grey-800 bg-sand-100 shadow-inset-sel'
                  : 'border-line-strong bg-surface',
              )}
              onClick={() => onSelectRank(rank)}
            >
              <span>{rankLabel(rank)}</span>
            </button>
          );
        })}
      </div>
      <div className="flex gap-1.5" role="radiogroup" aria-label="Suit">
        {SUITS.map((suit) => {
          const key = selectedRank ? cardKey({ s: suit, r: selectedRank }) : '';
          const used = selectedRank != null && usedKeys.has(key);
          const red = suit === 'H' || suit === 'D';
          return (
            <button
              key={suit}
              type="button"
              role="radio"
              aria-checked={selectedSuit === suit}
              className={cn(
                pickerBtn,
                'flex items-center justify-center gap-1 text-2xl',
                red ? 'text-danger' : 'text-grey-900',
                selectedSuit === suit
                  ? 'border-grey-800 bg-sand-100 shadow-inset-sel'
                  : 'border-line-strong bg-surface',
              )}
              disabled={disabled || !selectedRank || used}
              onClick={() => onSelectSuit(suit)}
            >
              {selectedRank ? (
                <span className="text-btn font-bold">
                  {rankLabel(selectedRank)}
                </span>
              ) : null}
              <span>{suitGlyph(suit)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
