import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Download, UserRound, UserRoundCheck } from 'lucide-react';
import { api, GameDetail } from '../api';
import { toUserMessage } from '../api/errors';
import { kvSet, LAST_OPENED_GAME } from '../offline/db';
import { isStandaloneGame } from '../offline/gameList';
import { hasGameNotes } from '../offline/notes';
import { GameHeader, type GameTab } from '../components/GameHeader';
import { SyncStatus } from '../components/SyncStatus';
import { gameLabel } from '../components/gameLabel';
import { RoundHeader } from '../components/RoundHeader';
import { TurnEditor } from '../components/TurnEditor';
import { Scoreboard } from '../components/Scoreboard';
import { ShareGameButton } from '../components/ShareGameButton';
import { EditRoundModal } from '../components/EditRoundModal';
import { GameNotes } from '../components/GameNotes';
import { SuperScorerPlay } from '../components/SuperScorerPlay';
import { CardEntry } from '../components/CardPicker';
import { BidReadyScreen } from '../components/BidReadyScreen';
import { BlockedScreen } from '../components/BlockedScreen';
import { hasTrumpCard } from '../offline/superPlay';
import { forbiddenLastBid as computeForbiddenLast } from '../offline/rules';
import { buildBidPayload, buildTrickPayload } from '../offline/payloads';
import {
  allLocked,
  applyTurnContinue,
  lastBidBlocked,
  trickSumBlocked,
} from '../offline/turnContinue';
import { signInLink, useAuth } from '../useAuth';
import { useGameData } from './useSyncedData';
import {
  downloadGameCsv,
  downloadGameJson,
  downloadGameXml,
} from '../exportGameCsv';
import {
  ActionTile, Button, ButtonLink, cn, Dialog, gameScreen, Notice,
  Page, Panel, panelScroll, playLayout, RetryNotice, row, stack,
} from '../ui';

function backDestination(state: unknown, game: GameDetail | null, goBack: () => void) {
  if (typeof state === 'object' && state && 'from' in state) {
    if (state.from === 'chat') {
      return 'chatId' in state && typeof state.chatId === 'string'
        ? `/stats/chat?chat=${encodeURIComponent(state.chatId)}`
        : '/stats/chat';
    }
    if (state.from === 'stats') return goBack;
    if (state.from === 'account') return '/account';
    if (state.from === 'home') return '/';
    if (state.from === 'history') return '/play/single';
  }
  return game?.tournamentId ? `/play/tournaments/${game.tournamentId}` : '/play/single';
}

export function GamePage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading: checkingAccount } = useAuth();
  const { data: game, update: setGame, error: loadError, refresh } = useGameData(id);
  const [error, setError] = useState<string | null>(null);
  const [selectedTab, setTab] = useState<GameTab>('play');
  const [editRound, setEditRound] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [pickingClaim, setPickingClaim] = useState(false);
  const [pendingClaim, setPendingClaim] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [claimBusy, setClaimBusy] = useState(false);
  const [claimMessage, setClaimMessage] = useState<string | null>(null);

  const resumeId = game && isStandaloneGame(game) && game.status !== 'COMPLETED' ? game.id : null;
  useEffect(() => {
    if (!resumeId) return;
    void kvSet(LAST_OPENED_GAME, resumeId).catch(() => setError('Couldn’t save this game’s shortcut on Home.'));
  }, [resumeId]);

  const current = useMemo(() => {
    if (!game || game.currentRound == null) return null;
    return game.rounds.find((r) => r.number === game.currentRound) ?? null;
  }, [game]);

  const [lockedBids, setLockedBids] = useState<Record<string, number>>({});
  const [expandedBidId, setExpandedBidId] = useState<string | null>(null);
  const [currentBid, setCurrentBid] = useState(0);
  const [forceBurn, setForceBurn] = useState(false);
  const [showBidRecap, setShowBidRecap] = useState(false);
  const [lockedTricks, setLockedTricks] = useState<Record<string, number>>({});
  const [expandedTrickId, setExpandedTrickId] = useState<string | null>(null);
  const [currentTricks, setCurrentTricks] = useState(0);

  useEffect(() => {
    if (!current || !game) return;
    const first = current.bidOrderPlayerIds[0] ?? null;
    setLockedBids({});
    setExpandedBidId(first);
    setCurrentBid(0);
    setForceBurn(false);
    setLockedTricks({});
    setExpandedTrickId(first);
    setCurrentTricks(0);
  }, [current?.id, game?.phase, game?.currentRound]);

  useEffect(() => {
    setShowBidRecap(false);
  }, [current?.id, game?.currentRound]);

  const bidOrder = current?.bidOrderPlayerIds ?? [];
  const handSize = current?.handSize ?? 0;
  const lastBidderId = bidOrder[bidOrder.length - 1];
  const lastBidValue =
    expandedBidId === lastBidderId
      ? currentBid
      : lastBidderId
        ? lockedBids[lastBidderId]
        : undefined;

  const priorBidSum = useMemo(() => {
    let sum = 0;
    for (let i = 0; i < bidOrder.length - 1; i++) {
      const pid = bidOrder[i];
      if (pid === expandedBidId) {
        sum += currentBid;
      } else {
        sum += lockedBids[pid] ?? 0;
      }
    }
    return sum;
  }, [lockedBids, bidOrder, expandedBidId, currentBid]);

  const forbiddenLast = useMemo(() => {
    if (!current || bidOrder.length === 0) return null;
    return computeForbiddenLast(priorBidSum, current.handSize);
  }, [current, bidOrder.length, priorBidSum]);

  const liveBidSum = useMemo(() => {
    return bidOrder.reduce((sum, pid) => {
      if (pid === expandedBidId) return sum + currentBid;
      return sum + (lockedBids[pid] ?? 0);
    }, 0);
  }, [bidOrder, expandedBidId, currentBid, lockedBids]);

  const lockedTrickSum = useMemo(
    () =>
      bidOrder.reduce((sum, pid) => {
        if (pid === expandedTrickId) return sum + currentTricks;
        return sum + (lockedTricks[pid] ?? 0);
      }, 0),
    [bidOrder, expandedTrickId, currentTricks, lockedTricks],
  );

  const othersTrickSum = useMemo(
    () =>
      bidOrder.reduce((sum, pid) => {
        if (pid === expandedTrickId) return sum;
        return sum + (lockedTricks[pid] ?? 0);
      }, 0),
    [bidOrder, expandedTrickId, lockedTricks],
  );

  const remainingTricks = handSize - othersTrickSum;

  const totalBidsForRound = useMemo(() => {
    if (!current) return 0;
    return current.entries.reduce((sum, e) => sum + (e.bid ?? 0), 0);
  }, [current]);

  const back = backDestination(location.state, game, () => navigate(-1));
  if (!game) {
    return (
      <>
        <SyncStatus />
        <BlockedScreen
          title="Game"
          backTo={back}
          loading={!loadError}
          message={loadError}
          onRetry={refresh}
        />
      </>
    );
  }

  const phase = game.phase;
  const isFinished = phase === 'completed' || game.status === 'COMPLETED';
  const inPerson = game.playMode !== 'ONLINE';
  const canPlay = inPerson && !isFinished;
  const canEdit = inPerson && !game.prelimEditsLocked;
  const tab = !inPerson || (isFinished && selectedTab === 'play') ? 'board' : selectedTab;
  const bidIllegal =
    lastBidValue !== undefined &&
    forbiddenLast !== null &&
    lastBidValue === forbiddenLast;
  const trickSumOk = lockedTrickSum === handSize;
  const bidsReady = allLocked(bidOrder, lockedBids) && expandedBidId == null;
  const tricksReady =
    allLocked(bidOrder, lockedTricks) && expandedTrickId == null;

  function setBidValue(n: number) {
    setCurrentBid(n);
    if (expandedBidId) {
      setLockedBids((prev) => ({ ...prev, [expandedBidId]: n }));
    }
  }

  function setTrickValue(n: number) {
    setCurrentTricks(n);
    if (expandedTrickId) {
      setLockedTricks((prev) => ({ ...prev, [expandedTrickId]: n }));
    }
  }

  function expandBid(pid: string) {
    setError(null);
    setExpandedBidId(pid);
    setCurrentBid(lockedBids[pid] ?? 0);
  }

  function expandTrick(pid: string) {
    setError(null);
    setExpandedTrickId(pid);
    setCurrentTricks(lockedTricks[pid] ?? 0);
  }

  function continueBid() {
    if (!expandedBidId || !current) return;
    setError(null);
    const { locked, nextId } = applyTurnContinue(
      bidOrder,
      lockedBids,
      expandedBidId,
      currentBid,
    );
    setLockedBids(locked);
    if (nextId == null) {
      setExpandedBidId(null);
      const blocked = lastBidBlocked(
        bidOrder,
        locked,
        current.handSize,
        computeForbiddenLast,
      );
      if (blocked) setError(blocked);
      return;
    }
    setExpandedBidId(nextId);
    setCurrentBid(locked[nextId] ?? 0);
  }

  function continueTricks() {
    if (!expandedTrickId) return;
    setError(null);
    const { locked, nextId } = applyTurnContinue(
      bidOrder,
      lockedTricks,
      expandedTrickId,
      currentTricks,
    );
    setLockedTricks(locked);
    if (nextId == null) {
      setExpandedTrickId(null);
      const blocked = trickSumBlocked(bidOrder, locked, handSize);
      if (blocked) setError(blocked);
      return;
    }
    setExpandedTrickId(nextId);
    setCurrentTricks(locked[nextId] ?? 0);
  }

  async function submitBids() {
    if (!game || !current) return;
    setError(null);
    const blocked = lastBidBlocked(
      bidOrder,
      lockedBids,
      current.handSize,
      computeForbiddenLast,
    );
    if (blocked) {
      setError(blocked);
      return;
    }
    const applyForceBurn = forceBurn && forbiddenLast !== null;
    setSaving(true);
    try {
      const updated = await api.setBids(
        game.id,
        current.number,
        buildBidPayload(game.players, lockedBids),
        applyForceBurn,
      );
      setGame(updated);
      setLockedBids({});
      setCurrentBid(0);
      setForceBurn(false);
      setShowBidRecap(!game.superScorer);
    } catch (e) {
      setError(toUserMessage(e, 'Failed to save bids'));
    } finally {
      setSaving(false);
    }
  }

  async function submitTricks() {
    if (!game || !current) return;
    setError(null);
    const blocked = trickSumBlocked(bidOrder, lockedTricks, handSize);
    if (blocked) {
      setError(blocked);
      return;
    }
    setSaving(true);
    try {
      const updated = await api.setTricks(
        game.id,
        current.number,
        buildTrickPayload(bidOrder, lockedTricks),
      );
      setGame(updated);
      setLockedTricks({});
      setCurrentTricks(0);
    } catch (e) {
      setError(toUserMessage(e, 'Failed to save tricks'));
    } finally {
      setSaving(false);
    }
  }

  const alreadyClaimed = user
    ? game.players.some((p) => p.userId === user.id)
    : false;
  const unclaimed = game.players.filter((p) => !p.userId);
  const canClaim = isFinished && !checkingAccount && !alreadyClaimed && unclaimed.length > 0;
  const { customName } = gameLabel(game);
  const choosingTrump = game.superScorer && phase === 'bidding' && !hasTrumpCard(current?.trumpCard);
  const phaseLabel = choosingTrump ? 'Choose trump'
    : phase === 'bidding' ? 'Bidding' : game.superScorer ? 'Play' : 'Scoring';

  if (pickingClaim) {
    return (
      <ClaimGameScreen
        players={unclaimed}
        pending={pendingClaim}
        busy={claimBusy}
        error={error}
        onPick={(p) => setPendingClaim(p)}
        onCancel={() => {
          setPickingClaim(false);
          setPendingClaim(null);
          setError(null);
        }}
        onCancelConfirm={() => setPendingClaim(null)}
        onConfirm={async () => {
          if (!pendingClaim) return;
          setClaimBusy(true);
          setError(null);
          try {
            const g = await api.claimSeat(game.id, pendingClaim.id);
            setGame(g);
            setClaimMessage(`Claimed ${possessive(pendingClaim.name)} game.`);
            setPickingClaim(false);
            setPendingClaim(null);
          } catch (e) {
            setError(toUserMessage(e, 'Could not claim'));
          } finally {
            setClaimBusy(false);
          }
        }}
      />
    );
  }

  return (
    <div className={gameScreen}>
      <div className="@container grid shrink-0 grid-cols-1 items-center gap-2">
        <GameHeader
          back={back}
          tab={tab}
          onChange={setTab}
          canPlay={canPlay}
          notes={inPerson ? (hasGameNotes(game.notes) ? 'saved' : 'empty') : undefined}
          board={game}
        />
        <SyncStatus inGame />
      </div>
      {loadError && <RetryNotice onRetry={refresh}>{loadError}</RetryNotice>}
      {error && <Notice>{error}</Notice>}
      {claimMessage && <Notice tone="success">{claimMessage}</Notice>}

      {tab === 'board' && (
        <div className={cn(panelScroll, stack)}>
          {inPerson && !customName && !canClaim && (
            <h1 className="sr-only">{isFinished ? 'Final scores' : 'Game scores'}</h1>
          )}
          {(customName || canClaim) && (
            <div className={cn(row, 'shrink-0 justify-between')}>
              {inPerson ? (
                <h1 className="min-w-0 truncate font-display text-2xl tracking-tight" title={customName ?? undefined}>
                  {customName ?? 'Final scores'}
                </h1>
              ) : (
                <span className="min-w-0 truncate font-650">{customName}</span>
              )}
              {canClaim && (user ? (
                <Button
                  kind="primary"
                  size="sm"
                  onClick={() => {
                    setError(null);
                    setClaimMessage(null);
                    setPickingClaim(true);
                  }}
                >
                  <UserRoundCheck size={17} aria-hidden /> Claim game
                </Button>
              ) : (
                <ButtonLink size="sm" {...signInLink}>Sign in to claim</ButtonLink>
              ))}
            </div>
          )}
          <Scoreboard
            game={game}
            standingsAction={isFinished && <ShareGameButton game={game} />}
            onEditRound={canEdit ? setEditRound : undefined}
          />
          {isFinished && (
            <div className="flex shrink-0 flex-wrap items-center justify-center gap-1">
              <span className="inline-flex items-center gap-1.5 text-meta font-medium text-muted">
                <Download size={16} aria-hidden /> Export
              </span>
              <Button kind="ghost" size="sm" aria-label="Export CSV" onClick={() => downloadGameCsv(game)}>CSV</Button>
              <Button kind="ghost" size="sm" aria-label="Export XML" onClick={() => downloadGameXml(game)}>XML</Button>
              <Button kind="ghost" size="sm" aria-label="Export JSON" onClick={() => downloadGameJson(game)}>JSON</Button>
            </div>
          )}
        </div>
      )}

      {tab === 'notes' && (
        <div className={cn(panelScroll, 'mx-auto w-full max-w-2xl')}>
          <h1 className="sr-only">Game notes</h1>
          <GameNotes
            notes={game.notes ?? []}
            readOnly={isFinished}
            onSave={async (notes) => {
              const updated = await api.updateNotes(game.id, notes);
              setGame(updated);
            }}
          />
        </div>
      )}

      {tab === 'play' &&
        current &&
        showBidRecap &&
        phase === 'tricks' &&
        !game.superScorer && (
          <BidReadyScreen
            roundNumber={current.number}
            handSize={handSize}
            firstPlayName={requireFirstPlayName(game, current)}
            forceBurn={current.forceBurn}
            bids={bidOrder.map((pid) => {
              const e = current.entries.find((x) => x.playerId === pid);
              if (!e || e.bid === null) {
                throw new Error('Missing bid on recap');
              }
              return {
                id: pid,
                name: e.playerName,
                bid: e.bid,
                last: pid === lastBidderId,
              };
            })}
            onGoToScoring={() => setShowBidRecap(false)}
          />
        )}

      {tab === 'play' &&
        current &&
        !(showBidRecap && phase === 'tricks' && !game.superScorer) && (
        <div className={playLayout}>
          <RoundHeader
            title={phaseLabel}
            round={current.number}
            handSize={handSize}
            trump={current.trumpCard}
            bids={choosingTrump ? undefined : phase === 'bidding' ? liveBidSum : totalBidsForRound}
            forceBurn={phase === 'tricks' && current.forceBurn}
          />
          {choosingTrump && (
            <div className={cn(panelScroll, 'mx-auto w-full max-w-xl')}>
              <Panel>
                <CardEntry
                  usedKeys={new Set()}
                  saving={saving}
                  onPick={async (trumpCard) => {
                    setError(null);
                    setSaving(true);
                    try {
                      const updated = await api.setSuperPlay(
                        game.id,
                        current.number,
                        { trumpCard, plays: [] },
                      );
                      setGame(updated);
                    } catch (e) {
                      setError(toUserMessage(e, 'Failed to save trump'));
                    } finally {
                      setSaving(false);
                    }
                  }}
                />
              </Panel>
            </div>
          )}

          {phase === 'bidding' && !choosingTrump && (
            <TurnEditor
              phase="bidding"
              players={bidOrder.map((id) => {
                const player = game.players.find((p) => p.id === id);
                if (!player) throw new Error(`Missing player ${id}`);
                return player;
              })}
              activeId={expandedBidId}
              locked={lockedBids}
              value={currentBid}
              max={handSize}
              forbidden={forbiddenLast}
              forceBurn={forceBurn}
              onForceBurn={setForceBurn}
              onChange={setBidValue}
              onSelect={expandBid}
              saving={saving}
              ready={bidsReady}
              blocked={bidIllegal}
              onContinue={bidsReady ? submitBids : continueBid}
            />
          )}

          {phase === 'tricks' && game.superScorer && (
            <SuperScorerPlay
              game={game}
              current={current}
              saving={saving}
              onSave={async (body) => {
                setError(null);
                setSaving(true);
                try {
                  const updated = await api.setSuperPlay(
                    game.id,
                    current.number,
                    body,
                  );
                  setGame(updated);
                } catch (e) {
                  setError(toUserMessage(e, 'Failed to save play'));
                } finally {
                  setSaving(false);
                }
              }}
            />
          )}

          {phase === 'tricks' && !game.superScorer && (
            <TurnEditor
              phase="tricks"
              players={bidOrder.map((id) => {
                const entry = current.entries.find((e) => e.playerId === id);
                if (!entry || entry.bid === null) throw new Error(`Missing bid for ${id}`);
                return { id, name: entry.playerName, bid: entry.bid };
              })}
              activeId={expandedTrickId}
              locked={lockedTricks}
              value={currentTricks}
              max={remainingTricks}
              onChange={setTrickValue}
              onSelect={expandTrick}
              saving={saving}
              ready={tricksReady}
              blocked={!trickSumOk}
              onContinue={tricksReady ? submitTricks : continueTricks}
            />
          )}
        </div>
      )}

      {canEdit && editRound != null && (
        <EditRoundModal
          game={game}
          roundNumber={editRound}
          onClose={() => setEditRound(null)}
          onSave={async (payload) => {
            const updated = await api.updateRound(game.id, editRound, payload);
            setGame(updated);
          }}
        />
      )}
    </div>
  );
}

function ClaimGameScreen({
  players,
  pending,
  busy,
  error,
  onPick,
  onCancel,
  onCancelConfirm,
  onConfirm,
}: {
  players: { id: string; name: string }[];
  pending: { id: string; name: string } | null;
  busy: boolean;
  error: string | null;
  onPick: (p: { id: string; name: string }) => void;
  onCancel: () => void;
  onCancelConfirm: () => void;
  onConfirm: () => void;
}) {
  return (
    <Page
      title="Claim game"
      back={onCancel}
      subtitle="Who did you play as?"
      error={!pending ? error : null}
    >
      <SyncStatus />
      {players.length === 0 && <p>No unclaimed seats.</p>}
      <div className="grid gap-3 tablet:grid-cols-2">
        {players.map((p) => (
          <ActionTile
            key={p.id}
            title={p.name}
            icon={UserRound}
            disabled={busy}
            onClick={() => onPick(p)}
          />
        ))}
      </div>
      {pending && (
        <Dialog title="Claim this game?" busy={busy} onClose={onCancelConfirm}>
          <p className="wrap-anywhere">{possessive(pending.name)} stats will count as yours.</p>
          {error && <Notice>{error}</Notice>}
          <Button kind="primary" block disabled={busy} onClick={onConfirm}>
            {busy ? 'Claiming…' : 'Claim game'}
          </Button>
        </Dialog>
      )}
    </Page>
  );
}

function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}'` : `${name}'s`;
}

function requireFirstPlayName(
  game: GameDetail,
  round: NonNullable<GameDetail['rounds'][number]>,
): string {
  const name =
    game.players.find((p) => p.id === round.firstBidderPlayerId)?.name ??
    round.entries.find((e) => e.isFirstBidder)?.playerName;
  if (!name) {
    throw new Error('Missing first play player');
  }
  return name;
}
