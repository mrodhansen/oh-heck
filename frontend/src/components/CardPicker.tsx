import { useState } from 'react';
import { Undo2 } from 'lucide-react';
import { isRed, rankLabel, suitName } from '../live/cards';
import { RANKS, SUITS, cardKey } from '../offline/superPlay';
import type { CardJson, Rank, Suit } from '../types/cards';
import { cn, selectedChoice } from '../ui';
import { Pip } from './GameArt';

type Props = {
  selectedRank: Rank | null;
  selectedSuit: Suit | null;
  usedKeys: ReadonlySet<string>;
  disabled?: boolean;
  onSelectRank: (rank: Rank) => void;
  onSelectSuit: (suit: Suit) => void;
  onUndo?: () => void;
};

const pickerBtn =
  'flex min-h-tap min-w-0 flex-1 cursor-pointer items-center justify-center rounded-btn border font-display transition-colors disabled:cursor-not-allowed disabled:opacity-35 desktop:min-h-14 phone-land:min-h-10';

export function CardEntry({ usedKeys, saving, onPick, onUndo }: {
  usedKeys: ReadonlySet<string>;
  saving: boolean;
  onPick: (card: CardJson) => void;
  onUndo?: () => void;
}) {
  const [rank, setRank] = useState<Rank | null>(null);
  const [suit, setSuit] = useState<Suit | null>(null);
  return (
    <CardPicker
      selectedRank={rank}
      selectedSuit={saving ? suit : null}
      usedKeys={usedKeys}
      disabled={saving}
      onUndo={onUndo}
      onSelectRank={setRank}
      onSelectSuit={(next) => {
        if (!rank || saving) return;
        setSuit(next);
        onPick({ s: next, r: rank });
      }}
    />
  );
}

export function CardPicker({
  selectedRank,
  selectedSuit,
  usedKeys,
  disabled,
  onSelectRank,
  onSelectSuit,
  onUndo,
}: Props) {
  return (
    <div className="@container flex flex-col gap-4 short-play:gap-2">
      <div
        className="grid grid-cols-7 gap-1.5 max-small:gap-1 phone-land:gap-1 phone-land:@max-tile:gap-0.5"
        role="group"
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
              aria-pressed={selectedRank === rank}
              disabled={disabled || allUsed}
              className={cn(
                pickerBtn,
                'text-lg leading-tight font-semibold text-grey-900 desktop:text-xl',
                selectedRank === rank
                  ? selectedChoice
                  : 'border-line bg-surface hover:enabled:border-accent',
              )}
              onClick={() => onSelectRank(rank)}
            >
              <span>{rankLabel(rank)}</span>
            </button>
          );
        })}
        {onUndo && (
          <button
            type="button"
            className={cn(pickerBtn, 'border-mint-line bg-mint text-accent hover:border-accent')}
            onClick={onUndo}
            aria-label="Undo"
            title="Undo"
            disabled={disabled}
          >
            <Undo2 size={18} aria-hidden />
          </button>
        )}
      </div>
      <div className="flex gap-1.5" role="group" aria-label="Suit">
        {SUITS.map((suit) => {
          const used = selectedRank != null && usedKeys.has(cardKey({ s: suit, r: selectedRank }));
          return (
            <button
              key={suit}
              type="button"
              aria-label={selectedRank ? `${rankLabel(selectedRank)} of ${suitName[suit]}` : suitName[suit]}
              className={cn(
                pickerBtn,
                'gap-1 text-2xl',
                isRed(suit) ? 'text-danger' : 'text-grey-900',
                selectedSuit === suit
                  ? selectedChoice
                  : 'border-line bg-surface hover:enabled:border-accent',
              )}
              disabled={disabled || !selectedRank || used}
              onClick={() => onSelectSuit(suit)}
            >
              {selectedRank ? (
                <span className="text-lg font-semibold">
                  {rankLabel(selectedRank)}
                </span>
              ) : null}
              <Pip suit={suit} className="size-5 desktop:size-6" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
