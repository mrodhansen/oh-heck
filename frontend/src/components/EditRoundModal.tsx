import { useMemo, useState } from 'react';
import { GameDetail } from '../api';
import { toUserMessage } from '../api/errors';
import { NumberStepper } from './NumberStepper';
import { forbiddenLastBid } from '../offline/rules';
import { Button, cn, Dialog, grid2, hint, Notice, row, stackSm, Switch } from '../ui';

type Props = {
  game: GameDetail;
  roundNumber: number;
  onClose: () => void;
  allowIncomplete?: boolean;
  onSave: (payload: {
    bids: { playerId: string; bid: number }[];
    tricks: { playerId: string; tricksTaken: number }[];
    forceBurn: boolean;
  }) => Promise<void>;
};

export function EditRoundModal({
  game,
  roundNumber,
  onClose,
  onSave,
  allowIncomplete = false,
}: Props) {
  const round = game.rounds.find((r) => r.number === roundNumber);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [forceBurn, setForceBurn] = useState(round?.forceBurn ?? false);

  const [bids, setBids] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    if (!round) return init;
    if (!round.complete && !allowIncomplete) return init;
    for (const e of round.entries) {
      init[e.playerId] = e.bid ?? 0;
    }
    return init;
  });

  const [tricks, setTricks] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    if (!round) return init;
    if (!round.complete && !allowIncomplete) return init;
    for (const e of round.entries) {
      init[e.playerId] = e.tricksTaken ?? 0;
    }
    return init;
  });

  const handSize = round?.handSize ?? 0;
  const bidOrder = round?.bidOrderPlayerIds ?? [];

  const forbiddenLast = useMemo(() => {
    if (!round) return null;
    let sum = 0;
    for (let i = 0; i < bidOrder.length - 1; i++) {
      const v = bids[bidOrder[i]!];
      if (v === undefined) return null;
      sum += v;
    }
    return forbiddenLastBid(sum, handSize);
  }, [bids, bidOrder, handSize, round]);

  const trickSum = Object.values(tricks).reduce((a, b) => a + b, 0);
  const tricksLeft = Math.max(0, handSize - trickSum);
  const lastId = bidOrder[bidOrder.length - 1];
  const invalidBid = forbiddenLast !== null && bids[lastId] === forbiddenLast;
  const canSave = !saving && !invalidBid && trickSum === handSize;
  const status = invalidBid
    ? `Dealer can’t bid ${forbiddenLast}`
    : trickBalance(trickSum, handSize);

  if (!round || (!round.complete && !allowIncomplete)) {
    return (
      <Dialog title="Edit round" onClose={onClose}>
        <Notice>Cannot edit an incomplete round.</Notice>
      </Dialog>
    );
  }

  async function submit() {
    if (!canSave) return;
    setError(null);
    setSaving(true);
    try {
      const bidPayload = game.players.map((p) => {
        const bid = bids[p.id];
        if (bid === undefined) {
          throw new Error(`Missing bid for ${p.name}`);
        }
        return { playerId: p.id, bid };
      });
      const trickPayload = game.players.map((p) => {
        const tricksTaken = tricks[p.id];
        if (tricksTaken === undefined) {
          throw new Error(`Missing tricks for ${p.name}`);
        }
        return { playerId: p.id, tricksTaken };
      });
      await onSave({
        bids: bidPayload,
        tricks: trickPayload,
        forceBurn,
      });
      onClose();
    } catch (e) {
      setError(toUserMessage(e, 'Save failed'));
      setSaving(false);
    }
  }

  return (
    <Dialog
      title={`Edit round ${roundNumber}`}
      onClose={onClose}
      busy={saving}
      footer={
        <div className={stackSm}>
          {error && <Notice>{error}</Notice>}
          <div className={cn(row, 'justify-between')}>
            <span role="status" className={cn('text-sm font-semibold tabular-nums', (invalidBid || trickSum !== handSize) && 'text-danger')}>
              {status}
            </span>
            <Button kind="primary" disabled={!canSave} onClick={submit}>
              {saving ? 'Saving…' : 'Save round'}
            </Button>
          </div>
        </div>
      }
    >
      <div className={cn(row, 'justify-between')}>
        <span className={hint}>{handSize} {handSize === 1 ? 'card' : 'cards'}</span>
        <Switch label="Force burn" checked={forceBurn} disabled={saving} onChange={(next) => {
          setError(null);
          setForceBurn(next);
        }} />
      </div>
      {bidOrder.map((pid) => {
        const player = game.players.find((x) => x.id === pid);
        if (!player) throw new Error(`Missing player ${pid}`);
        const dealer = pid === lastId;
        return (
          <fieldset key={pid} className="min-w-0 border-t border-line pt-2" disabled={saving}>
            <legend className="max-w-full pr-2 font-semibold wrap-anywhere">
              {player.name}
              {dealer && <span className={hint}> · Dealer</span>}
            </legend>
            <div className={cn(grid2, 'small:gap-6')}>
              <div role="group" aria-label={`Bid for ${player.name}`}>
                <div className={cn(hint, 'mb-1.5 text-center')}>
                  Bid{dealer && forbiddenLast !== null && ` (except ${forbiddenLast})`}
                </div>
                <NumberStepper
                  value={bids[pid]}
                  min={0}
                  max={handSize}
                  forbidden={dealer ? forbiddenLast : null}
                  onChange={(n) => {
                    setError(null);
                    setBids((prev) => ({ ...prev, [pid]: n }));
                  }}
                />
              </div>
              <div role="group" aria-label={`Tricks for ${player.name}`}>
                <div className={cn(hint, 'mb-1.5 text-center')}>Tricks</div>
                <NumberStepper
                  value={tricks[pid]}
                  min={0}
                  max={tricks[pid] + tricksLeft}
                  onChange={(n) => {
                    setError(null);
                    setTricks((prev) => ({ ...prev, [pid]: n }));
                  }}
                />
              </div>
            </div>
          </fieldset>
        );
      })}
    </Dialog>
  );
}

function trickBalance(total: number, handSize: number) {
  if (total === handSize) return `Tricks ${total}/${handSize}`;
  const difference = Math.abs(handSize - total);
  const unit = difference === 1 ? 'trick' : 'tricks';
  return total < handSize ? `${difference} ${unit} left` : `${difference} extra ${unit}`;
}
