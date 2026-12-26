import { ListOrdered, NotebookPen, Spade } from 'lucide-react';
import type { GameDetail } from '../api';
import { BackButton, gameTopbar, SegmentedControl } from '../ui';
import { CastScoreboardButton } from './CastScoreboardButton';

export type GameTab = 'play' | 'board' | 'notes';

export function GameHeader({
  back, tab, onChange, canPlay, notes, board,
}: {
  back: string | (() => void);
  tab: GameTab;
  onChange: (tab: GameTab) => void;
  canPlay: boolean;
  notes?: 'empty' | 'saved';
  board?: GameDetail | null;
}) {
  const options = [
    ...canPlay ? [{ value: 'play', label: 'Play', icon: Spade } as const] : [],
    { value: 'board', label: 'Board', icon: ListOrdered } as const,
    ...notes ? [{
      value: 'notes', label: 'Notes', icon: NotebookPen,
      indicator: notes === 'saved' ? 'has notes' : undefined,
    } as const] : [],
  ];
  return (
    <header className={gameTopbar}>
      <BackButton back={back} />
      {options.length > 1 ? (
        <SegmentedControl
          className="max-w-md justify-self-center"
          label="Game view"
          options={options}
          value={tab}
          onChange={onChange}
        />
      ) : (
        <h1 className="text-center font-display text-2xl tracking-tight">
          {board && board.status !== 'COMPLETED' ? 'Live scores' : 'Final scores'}
        </h1>
      )}
      {board && <CastScoreboardButton game={board} visible={tab === 'board'} />}
    </header>
  );
}
