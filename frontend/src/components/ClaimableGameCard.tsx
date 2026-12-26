import { Check } from 'lucide-react';
import { gameLabel } from './gameLabel';
import {
  matchingClaimablePlayers,
  type ClaimableGame,
} from '../auth';
import {
  cn,
  ListAction,
  listItem,
  listItemMeta,
  listItemStatus,
  listItemTitle,
} from '../ui';

export function ClaimableGameCard({
  game,
  user,
  selected,
  disabled,
  onToggle,
}: {
  game: ClaimableGame;
  user: { username: string; firstName: string; lastName: string };
  selected?: boolean;
  disabled?: boolean;
  onToggle?: (gameId: string) => void;
}) {
  const matchNames = matchingClaimablePlayers(game, user).map((p) => p.name);
  const status = formatGameStatus(game.status);
  const when = formatDate(game.finishedAt ?? game.createdAt);
  const { title, customName, players } = gameLabel(game);
  const body = (
    <>
      <div className="min-w-0">
        <p className={cn(listItemTitle, 'truncate', selected && 'font-bold')} title={title}>
          {title}
        </p>
        {customName && <p className={cn(listItemMeta, 'truncate')}>{players}</p>}
        <p className={cn(listItemStatus, 'wrap-anywhere')}>
          {status}
          {when ? ` · ${when}` : ''}
          {matchNames.length > 0 && ` · As ${matchNames.join(', ')}`}
        </p>
      </div>
      {onToggle ? (
        <span
          className={cn(
            'mt-0.5 grid size-5.5 shrink-0 place-items-center rounded-md border-2 border-line-strong text-meta font-bold leading-none text-surface',
            selected && 'border-ok bg-ok',
          )}
          aria-hidden
        >
          {selected && <Check size={16} />}
        </span>
      ) : null}
    </>
  );

  if (onToggle) {
    return (
      <button
        type="button"
        className={cn(
          listItem,
          'w-full cursor-pointer text-left',
          selected ? 'bg-mint' : 'hover:bg-surface-2',
        )}
        aria-pressed={selected === true}
        disabled={disabled}
        onClick={() => onToggle(game.id)}
      >
        {body}
      </button>
    );
  }

  return (
    <ListAction to={`/games/${game.id}`} state={{ from: 'account' }}>
      {body}
    </ListAction>
  );
}

function formatGameStatus(status: ClaimableGame['status']): string {
  switch (status) {
    case 'COMPLETED':
      return 'Completed';
    case 'PLAYING':
      return 'Playing';
    case 'BIDDING':
      return 'Bidding';
    case 'SETUP':
      return 'Setup';
  }
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
