import { ArrowRight, Check, CheckCircle2, ChevronRight } from 'lucide-react';
import { Button, cn, panel, selectionMark, Switch, turnLayout } from '../ui';
import { TrickPicker } from './TrickPicker';
import { useActivePlayer } from './useActivePlayer';

type Player = {
  id: string;
  name: string;
  bid?: number;
};

type Turn = {
  phase: 'bidding';
  forbidden: number | null;
  forceBurn: boolean;
  onForceBurn: (next: boolean) => void;
} | { phase: 'tricks' };

type Props = Turn & {
  players: Player[];
  activeId: string | null;
  locked: Record<string, number>;
  value: number;
  max: number;
  onChange: (value: number) => void;
  onSelect: (player: string) => void;
  onContinue: () => void;
  ready: boolean;
  saving: boolean;
  blocked: boolean;
};

export function TurnEditor(props: Props) {
  const {
    players, activeId, locked, value, max, onChange, onSelect,
    onContinue, ready, saving, blocked,
  } = props;
  const { active: selected, list } = useActivePlayer<HTMLButtonElement>(activeId);
  const active = players.find((player) => player.id === activeId);
  const bidding = props.phase === 'bidding';
  const dealerId = players[players.length - 1].id;
  const forbidden = bidding && activeId === dealerId ? props.forbidden : null;
  const invalid = value === forbidden;
  const action = ready ? (bidding ? 'Confirm bids' : 'Confirm tricks') : 'Continue';
  const remaining = max - value;

  return (
    <div className={turnLayout}>
      <div ref={list} className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain pb-1">
        <div className={cn(panel, '@container overflow-clip')}>
          {players.map((player, index) => {
            const current = activeId === player.id;
            const amount = current ? (invalid ? null : value) : locked[player.id];
            const role = player.id === dealerId ? 'Dealer' : index === 0 ? (bidding ? 'First' : 'Leads') : null;
            return (
              <button
                key={player.id}
                type="button"
                ref={current ? selected : null}
                aria-pressed={current}
                onClick={() => onSelect(player.id)}
                disabled={saving}
                className={cn(
                  'flex min-h-13 w-full cursor-pointer items-center gap-2.5 border-b border-line px-3 py-2 text-left last:border-0 focus-visible:-outline-offset-2 desktop:min-h-16 desktop:px-4 short:min-h-tap phone-land:min-h-9 phone-land:py-1 @max-tile:gap-1.5 @max-tile:px-2',
                  current ? 'bg-mint text-accent-hover' : 'hover:bg-surface-2',
                )}
              >
                <span className={cn(
                  'grid size-6 shrink-0 place-items-center rounded-full text-kicker font-bold @max-tile-icon:hidden',
                  current ? 'bg-accent text-white' : amount == null ? 'bg-sand-100 text-muted' : 'bg-mint text-accent',
                )} aria-hidden>
                  {current ? <ChevronRight size={16} /> : amount == null ? index + 1 : <Check size={15} />}
                </span>
                <span className={cn('min-w-0 flex-1 truncate font-650', current && selectionMark)} title={player.name}>{player.name}</span>
                {role && <span className="shrink-0 text-kicker font-medium text-muted">{role}</span>}
                <span className="shrink-0 text-right text-lg font-semibold tabular-nums">
                  {amount ?? '–'}
                  {player.bid != null && <span className="text-meta text-muted">/{player.bid}</span>}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex min-h-0 shrink-0 flex-col gap-3 overflow-y-auto overscroll-contain p-1 tablet:shrink desktop:gap-5 phone-land:shrink phone-land:gap-2 phone-land:py-0.5">
        <section className={cn(panel, 'flex shrink-0 flex-col gap-4 p-4 text-center desktop:p-7 short-play:gap-1.5 short-play:p-2')}>
          {active ? (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                <h2 aria-live="polite" className="min-w-0 flex-1 truncate text-left font-display text-2xl tracking-tight phone-land:text-xl" title={active.name}>
                  {active.name}
                </h2>
                <span className={cn('text-meta font-medium tabular-nums', invalid ? 'text-danger' : 'text-muted')}>
                  {!bidding ? `Bid ${active.bid} · ${remaining} left`
                    : forbidden !== null ? `Can’t bid ${forbidden}` : 'Bid'}
                </span>
              </div>
              <TrickPicker
                label={bidding ? 'Bid' : 'Tricks taken'}
                value={value}
                max={max}
                forbidden={forbidden}
                onChange={onChange}
                disabled={saving}
              />
            </>
          ) : (
            <div className="flex items-center justify-center gap-2 font-semibold text-accent" role="status">
              {!blocked && <CheckCircle2 size={20} aria-hidden />}
              {blocked ? 'Select a player to edit' : bidding ? 'All bids entered' : 'All tricks entered'}
            </div>
          )}
        </section>
        <div className="@container flex shrink-0 items-center gap-3 phone-land:gap-2">
          {bidding && forbidden !== null && (
            <Switch label="Force burn" checked={props.forceBurn} onChange={props.onForceBurn} disabled={saving} />
          )}
          <Button
            kind="primary"
            className="h-12 flex-1 phone-land:h-tap @max-3xs:px-2"
            disabled={saving || invalid || (ready ? blocked : !active)}
            onClick={onContinue}
          >
            {saving ? 'Saving…' : action}
            {!saving && <ArrowRight size={18} className="@max-3xs:hidden" aria-hidden />}
          </Button>
        </div>
      </div>
    </div>
  );
}
