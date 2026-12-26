import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, DoorOpen, Plus, UserRound, UsersRound, WifiOff } from 'lucide-react';
import { toUserMessage } from '../api/errors';
import { accountPlayerName } from '../auth';
import { MAX_PLAYER_NAME_LENGTH } from '../offline/rules';
import { liveApi, type LiveCreateResult } from '../live/api';
import { saveLiveAuth } from '../live/session';
import type { LiveLookup } from '../live/types';
import { useAuth } from '../useAuth';
import { useApiStatus, useOnline } from '../useOnline';
import {
  ActionTile, Button, card, cn, EmptyState, Page, PageLoading, SectionHeading,
  stack, TextField,
} from '../ui';

const roomForm = cn(card, stack, '@container phone-land:py-2');

export default function LiveHubPage() {
  const navigate = useNavigate();
  const online = useOnline();
  const ready = useApiStatus() === 'ready';
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const invite = params.get('code');
  const [code, setCode] = useState('');
  const [hostName, setHostName] = useState<string | null>(null);
  const [guestName, setGuestName] = useState<string | null>(null);
  const [lookup, setLookup] = useState<LiveLookup | null>(null);
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<'create' | 'join' | 'claim' | null>(null);
  const busy = pending !== null;
  const display = user ? accountPlayerName(user) : '';
  const host = hostName ?? display;
  const guest = guestName ?? display;

  useEffect(() => {
    setLookup(null);
    if (!ready || !invite) return;
    if (!/^\d{4}$/.test(invite)) {
      setParams({}, { replace: true });
      setError('Enter the four-digit game code.');
      return;
    }
    let alive = true;
    setCode(invite);
    liveApi.lookup(invite).then((result) => {
      if (!alive) return;
      setError(null);
      setLookup(result);
    }).catch((e: unknown) => {
      if (!alive) return;
      setError(toUserMessage(e, 'Could not find that game'));
      setParams({}, { replace: true });
    });
    return () => { alive = false; };
  }, [invite, ready, setParams, lookupAttempt]);

  async function enter(action: 'create' | 'join' | 'claim', request: () => Promise<LiveCreateResult>) {
    if (busy) return;
    setError(null);
    setPending(action);
    try {
      const result = await request();
      saveLiveAuth({
        sessionId: result.id,
        playerId: result.playerId,
        token: result.token,
        name: result.me.name,
        code: result.code,
      });
      navigate(`/live/${result.id}`, { replace: true });
    } catch (e) {
      setError(toUserMessage(e, action === 'create' ? 'Could not create game' : 'Could not join game'));
      if (action === 'claim') {
        // A different player may already have taken this seat.
        try {
          setLookup(await liveApi.lookup(code));
        } catch (refreshError) {
          setError(toUserMessage(refreshError, 'Could not refresh open seats'));
          setParams({}, { replace: true });
        }
      }
    } finally {
      setPending(null);
    }
  }

  function backToHub() {
    if (busy) return;
    setError(null);
    setParams({}, { replace: true });
  }

  if (!online || !ready || (invite && lookup?.code !== invite)) {
    return (
      <Page title="Play online" back={invite ? backToHub : '/'}>
        {!online ? <EmptyState icon={WifiOff}>Connect to the internet to play online.</EmptyState>
          : !ready ? <PageLoading key="connecting" label="Connecting…" />
            : <PageLoading key={invite} label="Finding game…" onRetry={() => setLookupAttempt((n) => n + 1)} />}
      </Page>
    );
  }

  if (lookup && invite) {
    const claiming = lookup.status === 'PLAYING';
    return (
      <Page
        title={claiming ? 'Take a seat' : 'Join game'}
        subtitle={`Game ${lookup.code} · ${lookup.presentCount}/${lookup.maxPlayers} players`}
        width="narrow"
        back={backToHub}
        error={error}
      >
        {claiming ? (
          <>
            {!lookup.gonePlayers.length && <EmptyState icon={UsersRound}>No open seats.</EmptyState>}
            {lookup.gonePlayers.map((player) => (
              <ActionTile
                key={player.id}
                title={player.name}
                description={player.isHost ? 'Play as host' : 'Take this seat'}
                icon={UserRound}
                disabled={busy}
                onClick={() => enter('claim', () => liveApi.claim(lookup.code, player.id))}
              />
            ))}
          </>
        ) : (
          <form className={cn(card, stack, 'shrink-0')} onSubmit={(e) => {
            e.preventDefault();
            void enter('join', () => liveApi.join(lookup.code, guest.trim()));
          }}>
            <TextField
              label="Your name"
              value={guest}
              onChange={(e) => {
                setGuestName(e.target.value);
                setError(null);
              }}
              maxLength={MAX_PLAYER_NAME_LENGTH}
              autoComplete="nickname"
              placeholder="Player name"
              autoFocus
              required
            />
            <Button type="submit" kind="primary" disabled={busy || !guest.trim()}>
              {busy ? 'Joining…' : 'Join game'} <ArrowRight size={18} aria-hidden />
            </Button>
          </form>
        )}
      </Page>
    );
  }

  return (
    <Page title="Play online" back="/" width="wide" error={error}>
      <div className="grid shrink-0 gap-4 tablet:grid-cols-2 desktop:gap-6 phone-land:grid-cols-2 phone-land:gap-3">
        <form className={roomForm} onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          setParams({ code });
        }}>
          <SectionHeading icon={DoorOpen}>Join a game</SectionHeading>
          <TextField
            label="Game code"
            value={code}
            onChange={(e) => {
              setCode(e.target.value.replace(/\D/g, '').slice(0, 4));
              setError(null);
            }}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="4 digits"
            className="tabular-nums"
            required
          />
          <Button type="submit" kind="primary" disabled={busy || code.length !== 4}>
            Continue <ArrowRight size={18} aria-hidden className="@max-tile-icon:hidden" />
          </Button>
        </form>
        <form className={roomForm} onSubmit={(e) => {
          e.preventDefault();
          void enter('create', () => liveApi.create(host.trim()));
        }}>
          <SectionHeading icon={UsersRound}>Host a game</SectionHeading>
          <TextField
            label="Your name"
            value={host}
            onChange={(e) => {
              setHostName(e.target.value);
              setError(null);
            }}
            maxLength={MAX_PLAYER_NAME_LENGTH}
            autoComplete="nickname"
            placeholder="Host name"
            required
          />
          <Button type="submit" kind="primary" disabled={busy || !host.trim()}>
            <Plus size={18} aria-hidden className="@max-tile-icon:hidden" /> {pending === 'create' ? 'Creating…' : 'Create game'}
          </Button>
        </form>
      </div>
    </Page>
  );
}
