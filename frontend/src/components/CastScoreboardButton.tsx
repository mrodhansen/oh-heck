import { useEffect, useState } from 'react';
import { Cast, Monitor, Square } from 'lucide-react';
import type { GameDetail } from '../api';
import { toUserMessage } from '../api/errors';
import { isCastUserCancel } from '../cast/snapshot';
import { initCast, sendCastBoard, startCastSession } from '../cast/sender';
import { currentTvScoreboardHref } from '../cast/tvUrl';
import { Button, CopyLinkButton, Dialog, IconButton, Notice, RetryNotice } from '../ui';

type Props = {
  game: GameDetail;
  visible: boolean;
};

export function CastScoreboardButton({ game, visible }: Props) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<CastSessionLike | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  const href = currentTvScoreboardHref(game.id);
  const watchSession = visible || session !== null;

  useEffect(() => {
    if (!watchSession) return;
    let alive = true;
    let unsubscribe: (() => void) | undefined;
    void initCast().then(({ context, sessionEvent }) => {
      if (!alive) return;
      const sync = () => setSession(context.getCurrentSession());
      context.addEventListener(sessionEvent, sync);
      unsubscribe = () => context.removeEventListener(sessionEvent, sync);
      sync();
    }).catch((e: unknown) => {
      if (alive) setError(toUserMessage(e, 'Casting is unavailable.'));
    });
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, [watchSession]);

  useEffect(() => {
    if (!session) {
      setSendError(null);
      return;
    }
    let alive = true;
    void sendCastBoard(session, game).then(() => {
      if (alive) setSendError(null);
    }).catch((e: unknown) => {
      if (alive) setSendError(toUserMessage(e, 'Could not update the TV.'));
    });
    return () => { alive = false; };
  }, [game, session, retry]);

  function close() {
    setOpen(false);
    setError(null);
  }

  function openTvBoard() {
    setError(null);
    const popup = window.open(href, 'oh-heck-tv');
    if (!popup) {
      setError('Pop-up blocked — copy the link or allow pop-ups.');
      return;
    }
    close();
  }

  async function castToTv() {
    setBusy(true);
    setError(null);
    try {
      setSession(await startCastSession());
      close();
    } catch (e) {
      if (isCastUserCancel(e)) return;
      setError(toUserMessage(e, 'Could not cast to TV.'));
    } finally {
      setBusy(false);
    }
  }

  if (!visible && !session) return null;
  return (
    <>
      <IconButton
        label="Cast scoreboard"
        icon={Cast}
        aria-haspopup="dialog"
        title={session ? 'Casting scoreboard' : 'Cast scoreboard'}
        className={session ? 'ring-2 ring-accent' : undefined}
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
      />
      {open ? (
        <Dialog title="Cast scoreboard" onClose={close}>
          {error && <Notice>{error}</Notice>}
          {session ? (
            <Button block onClick={() => {
              session.endSession(true);
              setSession(null);
              close();
            }}>
              <Square size={17} aria-hidden /> Stop casting
            </Button>
          ) : (
            <Button kind="primary" block disabled={busy} onClick={() => void castToTv()}>
              <Cast size={18} aria-hidden />
              {busy ? 'Connecting…' : 'Cast to TV'}
            </Button>
          )}
          <Button block onClick={openTvBoard}>
            <Monitor size={18} aria-hidden /> Open TV board
          </Button>
          <CopyLinkButton kind="ghost" block label="Copy TV link" href={href} />
        </Dialog>
      ) : null}
      {sendError && (
        <div className="col-span-full">
          <RetryNotice onRetry={() => setRetry((n) => n + 1)}>{sendError}</RetryNotice>
        </div>
      )}
    </>
  );
}
