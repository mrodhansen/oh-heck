import { Pencil, Trophy } from 'lucide-react';
import type { ReactNode } from 'react';
import type { GameDetail, Standing } from '../api';
import {
  buildRunningTotals,
  formatAppliedPoints,
  requireRunningTotal,
} from './scoreboardTotals';
import { cn, panel, PlaceBadge, score, SectionHeading } from '../ui';

type Props = {
  game: GameDetail;
  standingsAction?: ReactNode;
  onEditRound?: (roundNumber: number) => void;
  allowIncompleteEdit?: boolean;
  variant?: 'default' | 'tv';
};

function Standings({ standings, action }: { standings: Standing[]; action?: ReactNode }) {
  const ordered = [...standings].sort((a, b) => a.place - b.place);
  return (
    <section className={cn(panel, 'px-4 pb-1 desktop:px-5 phone-land:px-3')}>
      <div className={action ? 'py-2 desktop:py-3 phone-land:py-1' : 'py-3 desktop:py-4 phone-land:py-2'}>
        <SectionHeading icon={Trophy} action={action}>Standings</SectionHeading>
      </div>
      <ol className="grid gap-x-4 phone-land:@xs/page:@max-xl/page:grid-cols-2">
        {ordered.map((player) => (
          <li
            key={player.playerId}
            className="@container flex min-w-0 items-center gap-3 border-t border-line py-2 desktop:py-3 phone-land:gap-2 phone-land:py-1.5"
          >
            <PlaceBadge rank={player.place} />
            <div className="flex min-w-0 flex-1 items-center gap-x-2 board:flex-col board:items-start @max-tile:flex-col @max-tile:items-start">
              <span className="min-w-0 max-w-full flex-1 truncate font-650" title={player.playerName}>{player.playerName}</span>
              {player.roundsPlayed > 0 && (
                <span className="shrink-0 text-kicker text-muted tabular-nums desktop:text-meta">
                  Made {player.bidsMade}/{player.roundsPlayed}
                </span>
              )}
            </div>
            <span className={cn('min-w-7 text-right font-display text-xl font-semibold tabular-nums', player.total < 0 ? 'text-danger' : 'text-accent')}>
              {player.total}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

const heading = 'bg-surface-2 px-1 py-2.5 text-meta font-semibold text-grey-700';
const cell = 'border-t border-line px-1 py-2 align-middle';

export function Scoreboard({
  game, onEditRound, allowIncompleteEdit = false, variant = 'default', standingsAction,
}: Props) {
  const runningTotals = buildRunningTotals(game.rounds);
  const isTv = variant === 'tv';
  const firstColumn = cn('border-r border-line', !isTv && 'sticky left-0 z-1');
  return (
    <div className={isTv ? 'tv-scoreboard' : cn(
      'grid min-w-0 shrink-0 items-start gap-4 board:grid-cols-board desktop:gap-5',
      'phone-land:gap-3 phone-land:@xl/page:grid-cols-board-compact phone-land:@3xl/page:grid-cols-board',
    )}>
      {!isTv && <Standings standings={game.standings} action={standingsAction} />}
      <section className={cn(panel, 'overflow-clip', !isTv && '@container')}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3 desktop:px-5 desktop:py-4 phone-land:py-2">
          <SectionHeading>Scoreboard</SectionHeading>
          {!isTv && <span className="text-kicker text-muted">Change · tricks/bid</span>}
        </div>
        <div
          className={isTv ? 'overflow-visible' :
            'max-h-scores scroll-pt-11 overflow-auto overscroll-x-contain focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent @xl:max-h-none @xl:overflow-visible'}
          role="region"
          aria-label="Round scores"
          tabIndex={isTv ? undefined : 0}
        >
          <table className="scoreboard w-full border-separate border-spacing-0 text-center text-meta whitespace-nowrap tabular-nums">
            <caption className="sr-only">Running scores, points earned and tricks taken against bids</caption>
            <thead className={isTv ? undefined : 'sticky top-0 z-2'}>
              <tr>
                <th scope="col" className={cn(heading, firstColumn, 'w-20')}>Round</th>
                {game.players.map((p) => (
                  <th key={p.id} scope="col" className={cn(heading, !isTv && 'min-w-16')}>
                    <span className={cn('mx-auto block truncate', isTv ? 'max-w-32' : 'w-0 min-w-full')} title={p.name}>{p.name}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {game.rounds.map((round) => {
                const editable = !isTv && onEditRound && (round.complete || allowIncompleteEdit);
                const roundLabel = (
                  <span className="flex flex-col items-center font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="sr-only">Round </span>{round.number}
                      {editable && <Pencil size={13} aria-hidden />}
                    </span>
                    <span className="text-kicker font-normal text-muted">
                      {round.handSize} {round.handSize === 1 ? 'card' : 'cards'}
                    </span>
                    {round.forceBurn && <span className="text-kicker text-warn">Force burn</span>}
                  </span>
                );
                return (
                  <tr key={round.id}>
                    <th scope="row" className={cn(firstColumn, 'border-t border-line bg-surface px-1 py-1')}>
                      {editable && onEditRound ? (
                        <button
                          type="button"
                          className="flex min-h-tap w-full cursor-pointer items-center justify-center rounded-lg text-accent hover:bg-mint"
                          onClick={() => onEditRound(round.number)}
                        >
                          <span className="sr-only">Edit</span>
                          {roundLabel}
                        </button>
                      ) : roundLabel}
                    </th>
                    {game.players.map((p) => {
                      const entry = round.entries.find((x) => x.playerId === p.id);
                      const burn = round.forceBurn && (p.id === round.dealerPlayerId || p.seatIndex === round.dealerSeat);
                      const outline = burn && 'outline-2 -outline-offset-2 outline-danger';
                      if (!entry || entry.points === null) {
                        return (
                          <td key={p.id} className={cn(cell, 'text-muted', outline)}>
                            {entry?.bid != null ? `Bid ${entry.bid}` : '—'}
                          </td>
                        );
                      }
                      const made = entry.bid === entry.tricksTaken;
                      return (
                        <td key={p.id} className={cn(cell, !made && 'bg-banner', outline)}>
                          <span className={cn(score, made ? 'text-ok' : 'text-danger')}>
                            {requireRunningTotal(runningTotals, round.number, p.id)}
                          </span>
                          <div className="mt-0.5 text-kicker text-grey-600">
                            {formatAppliedPoints(entry.points)} · {entry.tricksTaken}/{entry.bid}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-mint">
                <th scope="row" className={cn(cell, firstColumn, 'bg-mint font-semibold text-accent-hover')}>Total</th>
                {game.players.map((player) => {
                  const standing = game.standings.find((s) => s.playerId === player.id);
                  if (!standing) throw new Error(`Missing standing for ${player.name}`);
                  return (
                    <td key={player.id} className={cn(cell, score, standing.total < 0 ? 'text-danger' : 'text-accent-hover')}>
                      {standing.total}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </div>
  );
}
