import { useEffect, useId, useMemo, useState } from 'react';
import { useHref } from 'react-router-dom';
import { Download, Share } from 'lucide-react';
import type { GameDetail } from '../api';
import { gameExportFilename } from '../exportGameCsv';
import { renderGameImage } from '../gameShareImage';
import { hasPendingGameChanges } from '../offline/gameList';
import { onSyncChange } from '../offline/sync';
import { gameLinkNotice, gameScorecard, nativeGameShare } from '../shareGame';
import {
  btnClass, Button, cn, CopyLinkButton, Dialog, hint, Loading, Notice, ReloadNotice, RetryNotice, Switch,
} from '../ui';
import { withTimeout } from '../withTimeout';

const PREPARE_MS = 10_000;
const SHARE_SHEET_MS = 120_000;

function useGameLink(gameId: string) {
  const path = useHref(`/games/${encodeURIComponent(gameId)}`);
  const [status, setStatus] = useState<'checking' | 'pending' | 'ready' | 'failed'>('checking');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let latest = 0;
    async function check() {
      const request = ++latest;
      try {
        const pending = await withTimeout(hasPendingGameChanges(gameId), PREPARE_MS, 'Sync check timed out.');
        if (request === latest) setStatus(pending ? 'pending' : 'ready');
      } catch {
        if (request === latest) setStatus('failed');
      }
    }
    void check();
    const unsubscribe = onSyncChange(check);
    return () => {
      latest++;
      unsubscribe();
    };
  }, [gameId, attempt]);

  return {
    status,
    url: status === 'ready' ? new URL(path, window.location.origin).href : null,
    retry() {
      setStatus('checking');
      setAttempt((n) => n + 1);
    },
  };
}

type Preview =
  | { key: string; status: 'failed' }
  | { key: string; status: 'ready'; file: File; src: string; alt: string };

function useGameImage(game: GameDetail) {
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<Preview | null>(null);
  const source = useMemo(() => {
    try {
      return { card: gameScorecard(game), filename: gameExportFilename(game, 1, 'png') };
    } catch {
      return { error: 'The final scores are incomplete or inconsistent.' };
    }
  }, [game]);

  // Sync refreshes the whole game, even when nothing in the picture has changed.
  const key = JSON.stringify([source, attempt]);
  useEffect(() => {
    setPreview(null);
    if (!source.card) return;
    let active = true;
    let src: string | undefined;
    const { card, filename } = source;
    // The system share sheet needs a ready file at the instant the user taps.
    void withTimeout(renderGameImage(card, filename), PREPARE_MS, 'Image timed out.')
      .then((file) => {
        if (!active) return;
        src = URL.createObjectURL(file);
        setPreview({ key, status: 'ready', file, src, alt: card.alt });
      })
      .catch(() => {
        if (active) setPreview({ key, status: 'failed' });
      });
    return () => {
      active = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [key]);

  const current = preview?.key === key ? preview : null;
  return {
    image: current?.status === 'ready' ? current : null,
    sourceError: source.error,
    failed: current?.status === 'failed',
    retry: () => setAttempt((n) => n + 1),
    onImageError: () => setPreview({ key, status: 'failed' }),
  };
}

export function ShareGameButton({ game }: { game: GameDetail }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        kind="primary"
        size="sm"
        aria-haspopup="dialog"
        title="Share game"
        className="@max-tile/heading:px-2"
        onClick={() => setOpen(true)}
      >
        <Share size={17} aria-hidden className="@max-tile/heading:hidden" />
        Share
      </Button>
      {open && (
        <Dialog title="Share game" wide onClose={() => setOpen(false)}>
          <ShareOptions key={game.id} game={game} />
        </Dialog>
      )}
    </>
  );
}

function ShareOptions({ game }: { game: GameDetail }) {
  const link = useGameLink(game.id);
  const preview = useGameImage(game);
  const { image } = preview;
  const [includeLink, setIncludeLink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noticeId = useId();
  const notice = link.url && gameLinkNotice(game);
  const linkDescription = notice ? noticeId : undefined;
  const native = useMemo(() => {
    if (!image && !preview.failed && !preview.sourceError) return null;
    return nativeGameShare(navigator, image?.file ?? null, link.url);
  }, [image, preview.failed, preview.sourceError, link.url]);
  const combined = native?.kind === 'image' && native.withLink;

  async function share() {
    if (!native || busy) return;
    setBusy(true);
    setError(null);
    try {
      const data = includeLink && combined ? combined : native.data;
      await withTimeout(navigator.share(data), SHARE_SHEET_MS, 'Sharing timed out.');
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        setError('Couldn’t share. Try again or use a separate option.');
      }
    } finally {
      setBusy(false);
    }
  }

  const shareImage = native?.kind === 'image';
  const saveBesideCopy = shareImage && !!link.url;
  const secondary = '@max-xs/actions:gap-1 @max-xs/actions:px-2 @max-tile/actions:p-1 @max-tile/actions:text-btn-sm';
  return (
    <div className="@container/share flex min-h-0 flex-col">
      <div className={cn(
        'flex min-h-0 flex-col items-center-safe gap-4 short:gap-2',
        image && '@xl/share:grid @xl/share:max-h-128 @xl/share:grid-cols-wide-left @xl/share:grid-rows-1 @xl/share:gap-6',
        image && 'phone-land:grid phone-land:max-h-64 phone-land:grid-cols-2 phone-land:grid-rows-1 phone-land:gap-2 phone-land:@max-xl/share:grid-cols-turn',
      )}>
        {preview.sourceError ? (
          <ReloadNotice>{preview.sourceError}</ReloadNotice>
        ) : preview.failed ? (
          <RetryNotice onRetry={preview.retry}>Couldn’t create the scorecard image.</RetryNotice>
        ) : image ? (
          <img
            src={image.src}
            alt={image.alt}
            onError={preview.onImageError}
            className="mx-auto min-h-36 max-h-112 max-w-full rounded-card shadow-card @xl/share:max-h-full phone-land:min-h-0 phone-land:max-h-full"
          />
        ) : <Loading label="Preparing image…" />}
        <div className="@container/actions flex w-full min-w-0 shrink-0 flex-col gap-3 short:gap-2 phone-land:@max-xs/share:gap-1">
          {combined && (
            <Switch
              label="Include game link"
              aria-describedby={linkDescription}
              checked={includeLink}
              onChange={setIncludeLink}
              disabled={busy}
            />
          )}
          {shareImage && (
            <Button
              block kind="primary" disabled={busy} onClick={share} className="@max-tile/actions:p-1"
              aria-describedby={includeLink && combined ? linkDescription : undefined}
            >
              <Share size={18} aria-hidden className="@max-tile/actions:hidden" />
              {includeLink && combined ? 'Share image and link' : 'Share image'}
            </Button>
          )}
          <div className={cn('grid grid-cols-1 gap-2', link.url && native && '@tile-icon/actions:grid-cols-2')}>
            {image && (
              <a
                className={btnClass({
                  kind: shareImage ? 'default' : 'primary',
                  className: saveBesideCopy ? secondary : 'col-span-full',
                })}
                href={image.src}
                download={image.file.name}
              >
                <Download size={18} aria-hidden className={saveBesideCopy ? '@max-xs/actions:hidden' : undefined} />
                Save image
              </a>
            )}
            {native?.kind === 'link' && (
              <Button onClick={share} disabled={busy} aria-describedby={linkDescription} className={secondary}>
                Share link
              </Button>
            )}
            {link.url && (
              <CopyLinkButton href={link.url} aria-describedby={linkDescription} className={secondary} />
            )}
          </div>
          {notice && <p id={noticeId} role="status" className={hint}>{notice}</p>}
          {link.status === 'pending' && <p role="status" className={hint}>The link will be available after this game syncs.</p>}
          {link.status === 'failed' && <RetryNotice onRetry={link.retry}>Couldn’t check if this game has synced.</RetryNotice>}
          {error && <Notice reveal>{error}</Notice>}
        </div>
      </div>
    </div>
  );
}
