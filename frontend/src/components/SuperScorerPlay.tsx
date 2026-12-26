import { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import type { GameDetail, RoundDetail } from '../api';
import { CardEntry } from './CardPicker';
import { Pip } from './GameArt';
import { rankLabel, suitName } from '../live/cards';
import { buildSuperPlay, playsFromRound } from '../offline/superPlay';
import type { CardJson } from '../types/cards';
import { cn, hint, panel, Panel, turnLayout } from '../ui';
import { useActivePlayer } from './useActivePlayer';

type Props = {
  game: GameDetail;
  current: RoundDetail;
  saving: boolean;
  onSave: (body: {
    trumpCard: CardJson | null;
    plays: { playerId: string; card: CardJson }[];
  }) => Promise<void>;
};

export function SuperScorerPlay({ game, current, saving, onSave }: Props) {
  const plays = useMemo(() => playsFromRound(current), [current]);
  const view = useMemo(() => buildSuperPlay({
    playerCount: game.players.length,
    firstLeadSeat: current.firstBidderSeat,
    handSize: current.handSize,
    players: game.players,
    trumpCard: current.trumpCard ?? null,
    plays,
  }), [game.players, current, plays]);
  const recorded = plays.map(({ playerId, s, r }) => ({ playerId, card: { s, r } }));
  const turn = game.players.find((p) => p.id === view.turnPlayerId);
  const last = view.completed.at(-1);
  const leading = last && !view.current?.plays.length && last.winnerPlayerId === turn?.id;
  const trick = Math.min(view.completed.length + 1, current.handSize);

  const { active, list } = useActivePlayer<HTMLLIElement>(turn?.id);

  function playCard(card: CardJson) {
    if (!view.trumpCard) return onSave({ trumpCard: card, plays: [] });
    if (!turn) throw new Error('Missing player for this turn');
    return onSave({
      trumpCard: view.trumpCard,
      plays: [...recorded, { playerId: turn.id, card }],
    });
  }

  return (
    <div className={turnLayout}>
      <div
        ref={list}
        tabIndex={0}
        role="region"
        aria-label="Player turns"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-1 focus-visible:outline-2 focus-visible:outline-accent"
      >
        <ol className={cn(panel, 'overflow-clip')} aria-label="Tricks taken and bids">
          {current.bidOrderPlayerIds.map((id) => {
            const entry = current.entries.find((e) => e.playerId === id);
            if (!entry || entry.bid === null) throw new Error('Missing bid for this turn');
            const card = view.current?.plays.find((play) => play.playerId === id);
            const isTurn = turn?.id === id && !!view.trumpCard;
            return (
              <li
                key={id}
                ref={isTurn ? active : null}
                className={cn(
                  'flex min-h-13 items-center gap-2 border-b border-line px-3 py-1.5 last:border-0 desktop:min-h-16 short:min-h-tap phone-land:min-h-9 phone-land:py-1',
                  isTurn && 'bg-mint text-accent-hover',
                )}
              >
                {isTurn && <ChevronRight size={18} aria-hidden className="shrink-0" />}
                <span className="min-w-0 flex-1 truncate font-650">{entry.playerName}</span>
                {card && (
                  <span className="flex items-center gap-1 font-display font-semibold" role="img" aria-label={`${rankLabel(card.r)} of ${suitName[card.s]}`}>
                    {rankLabel(card.r)}<Pip suit={card.s} className="size-4" />
                  </span>
                )}
                <span className="text-lg font-semibold tabular-nums">
                  {view.tricksTakenByPlayerId[id]}<span className="text-meta text-muted">/{entry.bid}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      <div className="@container min-h-0 shrink-0 overflow-y-auto overscroll-contain p-1">
        <Panel className="phone-land:@max-tile:px-1 portrait:short-play:gap-1.5 portrait:short-play:p-2">
          <div className="flex min-w-0 items-center justify-between gap-2" aria-live="polite">
            <h2 className="min-w-0 truncate font-display text-2xl tracking-tight short-play:text-xl">
              {view.trumpCard ? turn?.name : 'Choose trump'}
            </h2>
            <span className={cn(hint, 'shrink-0')}>
              {leading && <span className="mr-2 font-semibold text-accent">Leads</span>}
              Trick {trick}/{current.handSize}
            </span>
          </div>
          <CardEntry
            key={plays.length}
            usedKeys={new Set(view.usedKeys)}
            saving={saving}
            onPick={playCard}
            onUndo={recorded.length > 0
              ? () => onSave({ trumpCard: view.trumpCard, plays: recorded.slice(0, -1) })
              : undefined}
          />
        </Panel>
      </div>
    </div>
  );
}
