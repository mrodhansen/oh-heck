import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Crown, LogOut, UsersRound } from 'lucide-react';
import { api, type GameDetail } from '../api';
import { HttpError, toUserMessage } from '../api/errors';
import { BlockedScreen } from '../components/BlockedScreen';
import { GameHeader, type GameTab } from '../components/GameHeader';
import { LivePlayTable } from '../components/LivePlayTable';
import { Scoreboard } from '../components/Scoreboard';
import { ShareGameButton } from '../components/ShareGameButton';
import { liveApi } from '../live/api';
import { clearLiveAuth, loadLiveAuth } from '../live/session';
import type { LiveAuth, LiveView } from '../live/types';
import { useApiStatus } from '../useOnline';
import { useSocketRoom } from '../useSocketRoom';
import { usePageData } from './useSyncedData';
import {
  Button, ButtonLink, cn, CopyLinkButton, Dialog, gameScreen, hint, Notice, Page, PageLoading, panel,
  Panel, panelScroll, RetryNotice, row, stack,
} from '../ui';

export default function LiveSessionPage() {
  const { id } = useParams<{ id: string }>();
  const auth = useMemo(() => id ? loadLiveAuth(id) : null, [id]);
  if (!auth) {
    return (
      <Page title="Play online" back="/" width="narrow">
        <Notice tone="info">Enter the game code to take a seat.</Notice>
        <ButtonLink kind="primary" to="/play/live">Enter code</ButtonLink>
      </Page>
    );
  }
  return <Session key={auth.sessionId} auth={auth} />;
}

function Session({ auth: { sessionId: id, token, code, playerId } }: { auth: LiveAuth }) {
  const navigate = useNavigate();
  const load = useCallback(() => liveApi.get(id, token), [id, token]);
  const { data: view, update: setView, error: loadError, errorStatus, refresh } = usePageData(load, 'Could not refresh game');
  const connection = useApiStatus();
  const ready = connection === 'ready';
  const [board, setBoard] = useState<GameDetail | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [boardAttempt, setBoardAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<GameTab>('play');
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const exiting = useRef(false);
  const finished = view?.phase === 'complete' || view?.status === 'COMPLETED';
  const showBoard = finished || tab === 'board';
  const gameId = view?.gameId;
  const watchBoard = showBoard || board !== null;
  const bidsPlaced = view?.bids.filter((player) => player.bid !== null).length;

  useSocketRoom(`live:${id}`, 'live:update', () => {
    if (!exiting.current) void refresh();
  }, { token, playerId: view?.me.playerId ?? playerId });

  useEffect(() => {
    // Bids and round results change the linked scoreboard. Individual cards do not.
    setBoardError(null);
    if (!watchBoard || !gameId || !ready) return;
    let alive = true;
    api.getGame(gameId).then((game) => {
      if (!alive) return;
      setBoard(game);
    }).catch((e: unknown) => {
      if (alive) setBoardError(toUserMessage(e, 'Scoreboard unavailable'));
    });
    return () => { alive = false; };
  }, [watchBoard, gameId, view?.roundNumber, bidsPlaced, finished, boardAttempt, ready]);

  function showFailure(e: unknown, failure: string) {
    if (e instanceof HttpError && (e.status === 403 || e.status === 404)) {
      void refresh();
    } else {
      setError(toUserMessage(e, failure));
    }
  }

  async function act(request: () => Promise<LiveView>, failure: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setView(await request());
    } catch (e) {
      showFailure(e, failure);
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    if (busy) return;
    exiting.current = true;
    setBusy(true);
    setError(null);
    try {
      if (!finished) await liveApi.leave(id, token);
      clearLiveAuth(id);
      navigate('/play/live', { replace: true });
    } catch (e) {
      exiting.current = false;
      showFailure(e, 'Could not leave');
      setBusy(false);
    }
  }

  if (errorStatus === 403 || errorStatus === 404) {
    return (
      <Page title="Play online" back="/play/live" width="narrow">
        {errorStatus === 403 ? (
          <>
            <Notice tone="warning">Your seat is no longer connected to game {code}.</Notice>
            <ButtonLink kind="primary" to={`/play/live?code=${code}`} replace>Check open seats</ButtonLink>
          </>
        ) : <Notice tone="info">This game has closed.</Notice>}
      </Page>
    );
  }
  if (!view) {
    return <BlockedScreen title="Play online" backTo="/play/live" loading={!loadError} message={loadError} onRetry={refresh} />;
  }
  const lobby = view.status === 'LOBBY';
  const endingLobby = lobby && view.me.isHost;
  const warning = connection === 'offline' ? `Offline · Game ${view.code}`
    : !ready ? 'Reconnecting…'
      : !lobby && !finished && view.goneCount > 0
        ? `${view.goneCount} open ${view.goneCount === 1 ? 'seat' : 'seats'} · Code ${view.code}`
        : null;
  const connectionNotice = (
    <>
      {warning && (lobby || showBoard) && <Notice tone="warning">{warning}</Notice>}
      {ready && loadError && <RetryNotice onRetry={refresh}>{loadError}</RetryNotice>}
    </>
  );
  const openLeave = () => {
    if (busy) return;
    if (finished) void leave();
    else setLeaving(true);
  };
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const invite = `${window.location.origin}${base}/play/live?code=${view.code}`;
  const copyButton = <CopyLinkButton size="sm" href={invite} />;
  const refreshBoard = () => setBoardAttempt((n) => n + 1);

  return (
    <>
      {lobby ? (
        <Page
          title="Waiting room"
          width="wide"
          error={error}
          actions={
            <Button kind="ghost" disabled={busy} onClick={openLeave}>
              <LogOut size={18} aria-hidden /> Leave
            </Button>
          }
        >
          {connectionNotice}
          <div className="grid shrink-0 gap-4 tablet:grid-cols-2 tablet:items-start desktop:gap-6 phone-land:grid-cols-2 phone-land:items-start">
            <div className={cn(stack, 'tablet:sticky tablet:top-0 phone-land:sticky phone-land:top-0')}>
              <section className="flex flex-col items-center gap-3 rounded-card bg-felt p-6 text-card-face desktop:py-10 phone-land:gap-2 phone-land:p-4">
                <h2 className="font-sans text-label font-medium text-mint">Game code</h2>
                <p className="mb-1 font-display text-5xl leading-none font-semibold tracking-widest tabular-nums desktop:text-6xl phone-land:text-4xl">{view.code}</p>
                {copyButton}
              </section>
              {view.me.isHost ? (
                <Button
                  block
                  kind="primary"
                  disabled={!view.canStart || busy || !ready}
                  onClick={() => act(() => liveApi.start(id, token), 'Could not start game')}
                >
                  {busy ? 'Starting…' : view.canStart ? 'Start game' : 'Waiting for players'}
                </Button>
              ) : <p className={cn(hint, 'text-center')}>Waiting for the host to start…</p>}
            </div>
            <Panel
              title="Players"
              icon={UsersRound}
              action={<span className={hint}>{view.players.filter((p) => !p.gone).length}/{view.maxPlayers}</span>}
            >
              <ol aria-live="polite" className="@container">
                {view.players.map((p) => (
                  <li key={p.id} className="flex min-h-13 items-center gap-3 border-t border-line py-1.5 phone-land:min-h-10 phone-land:py-1 @max-tile:gap-1.5">
                    <span className={cn(
                      'grid size-8 shrink-0 place-items-center rounded-full text-label font-650',
                      p.isHost ? 'bg-parchment text-warn' : 'bg-mint text-accent',
                    )}>
                      {p.isHost ? <Crown size={17} aria-hidden /> : p.seatIndex + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-semibold" title={p.name}>{p.name}</span>
                    {p.id === view.me.playerId && <span className="text-meta font-semibold text-accent">You</span>}
                    {p.isHost && <span className={cn(hint, '@max-tile:sr-only')}>Host</span>}
                    {p.gone && <span className="text-meta text-warn">Left</span>}
                  </li>
                ))}
              </ol>
            </Panel>
          </div>
        </Page>
      ) : (
        <div className={gameScreen}>
          <GameHeader back={openLeave} tab={finished ? 'board' : tab} onChange={setTab} canPlay={!finished} board={board} />
          {connectionNotice}
          {error && !leaving && <Notice>{error}</Notice>}
          {ready && watchBoard && boardError && (
            <RetryNotice onRetry={refreshBoard}>{boardError}</RetryNotice>
          )}
          {showBoard ? (
            <div className={cn(panelScroll, stack)}>
              {!finished && (
                <div className={cn(panel, row, 'shrink-0 flex-wrap px-3 py-2 desktop:px-5')}>
                  <h1 className="mr-auto font-display text-2xl tracking-wide tabular-nums">
                    <span className="sr-only">Game code </span>{view.code}
                  </h1>
                  {copyButton}
                  <Button kind="ghost" size="sm" onClick={openLeave} disabled={busy}>Leave</Button>
                </div>
              )}
              {board && (
                <Scoreboard
                  game={board}
                  standingsAction={finished && board.status === 'COMPLETED' && <ShareGameButton game={board} />}
                />
              )}
              {!board && !boardError && ready && (view.gameId
                ? <PageLoading label="Loading scoreboard…" onRetry={refreshBoard} />
                : <Notice>No scoreboard for this game.</Notice>)}
            </div>
          ) : (
            <LivePlayTable
              view={view}
              busy={busy}
              connected={ready}
              warning={warning}
              onBid={(bid, burn) => act(() => liveApi.bid(id, token, bid, burn), 'Bid failed')}
              onPlay={(card) => act(() => liveApi.play(id, token, card), 'Play failed')}
            />
          )}
        </div>
      )}
      {leaving && (
        <Dialog title={endingLobby ? 'End waiting room?' : 'Leave game?'} busy={busy} onClose={() => setLeaving(false)}>
          {error && <Notice>{error}</Notice>}
          <p>{endingLobby ? 'This closes the room for everyone.'
            : lobby ? 'You can rejoin with the game code.'
              : `Your seat will open up. Use code ${view.code} to take it back if it’s still open.`}</p>
          <div className="flex justify-end gap-2">
            <Button disabled={busy} kind="ghost" onClick={() => setLeaving(false)}>Stay</Button>
            <Button disabled={busy} kind="danger" onClick={leave}>
              {busy ? 'Leaving…' : endingLobby ? 'End room' : 'Leave game'}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
