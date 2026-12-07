import { useState } from 'react';
import { CardPicker } from './CardPicker';
import type { CardJson, Rank, Suit } from '../types/cards';
import { playMiddle } from '../ui';

type Props = {
  saving: boolean;
  onSave: (trumpCard: CardJson) => Promise<void>;
};

export function SuperScorerTrump({ saving, onSave }: Props) {
  const [rank, setRank] = useState<Rank | null>(null);
  const [suit, setSuit] = useState<Suit | null>(null);

  function pickRank(next: Rank) {
    setRank(next);
    setSuit(null);
  }

  function pickSuit(next: Suit) {
    if (!rank || saving) return;
    const card = { s: next, r: rank };
    setSuit(next);
    void onSave(card).then(() => {
      setRank(null);
      setSuit(null);
    });
  }

  return (
    <div className={playMiddle}>
      <div className="flex min-h-0 flex-col gap-2.5 overflow-auto px-0.5 pb-2">
        <CardPicker
          selectedRank={rank}
          selectedSuit={suit}
          usedKeys={new Set()}
          disabled={saving}
          onSelectRank={pickRank}
          onSelectSuit={pickSuit}
        />
      </div>
    </div>
  );
}
