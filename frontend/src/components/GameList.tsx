import { Trophy } from 'lucide-react';
import type { GameSummary } from '../api';
import { TOTAL_ROUNDS } from '../offline/rules';
import { cn, list, ListAction, ListSummary, StatusBadge } from '../ui';
import { gameLabel } from './gameLabel';

const date = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
});

export function GameList({ games, from }: { games: GameSummary[]; from: 'home' | 'history' }) {
  return (
    <div className={list}>
      {games.map((game) => {
        const finished = game.status === 'COMPLETED';
        const leaders = game.standings.filter((player) => player.place === 1);
        const [leader] = leaders;
        const { title, customName, players } = gameLabel(game);
        const timestamp = game.finishedAt ?? game.createdAt;
        const when = date.format(new Date(timestamp));
        return (
          <ListAction key={game.id} to={`/games/${game.id}`} state={{ from }}>
            <ListSummary
              title={title}
              detail={
                <span className="flex gap-1">
                  <time dateTime={timestamp} className="shrink-0">{when}</time>
                  {customName && <span className="truncate max-tablet:sr-only">· {players}</span>}
                </span>
              }
            >
              {leader && (finished || leader.roundsPlayed > 0) && (
                <span className={cn('min-w-0 max-w-1/3 items-center gap-1.5 text-meta font-medium', finished ? 'flex' : 'hidden tablet:flex')}>
                  <Trophy size={15} className="shrink-0 text-warn" aria-hidden />
                  <span className="sr-only">{finished ? 'Winner' : 'Leading'}: </span>
                  <span className="truncate" title={leaders.map((p) => p.playerName).join(', ')}>
                    {leaders.length > 1 ? 'Tie' : leader.playerName}
                  </span>
                  <strong className="tabular-nums">{leader.total}</strong>
                </span>
              )}
              {!finished && (
                <StatusBadge>
                  {game.currentRound == null ? 'Setup' : `Round ${game.currentRound}/${TOTAL_ROUNDS}`}
                </StatusBadge>
              )}
            </ListSummary>
          </ListAction>
        );
      })}
    </div>
  );
}
