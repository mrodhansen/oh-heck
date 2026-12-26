import { useMemo, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight, CloudDownload, KeyRound, LogOut, Settings2, Trash2,
} from 'lucide-react';
import { accountDisplayName, authApi, type AuthUser } from '../auth';
import { api } from '../api';
import { playersForRange, rankBestPlayers } from './bestPlayers';
import { usePageData } from './useSyncedData';
import { toUserMessage } from '../api/errors';
import { ClaimableGameCard } from '../components/ClaimableGameCard';
import { signInLink, useAuth } from '../useAuth';
import { usePwaUpdate } from '../usePwaUpdate';
import { applyAppUpdate, checkForAppUpdate } from '../pwa/update';
import { clearLocalGameCache } from '../offline/sync';
import {
  Button, ButtonLink, card, cn, Dialog, Disclosure, grid2, hint, list, Metric, Notice,
  Page, PageLoading, Panel, RetryNotice, SectionHeading, SegmentedControl, stack, stackSm, TextField,
} from '../ui';

const CLAIM_PREVIEW = 3;
const modes = [
  { value: 'signin', label: 'Sign in' },
  { value: 'register', label: 'Register' },
] as const;

export default function AccountPage() {
  const { user, loading, refresh } = useAuth();
  const { state } = useLocation();
  const navigate = useNavigate();
  const back = state === signInLink.state ? () => navigate(-1) : undefined;
  return (
    <Page title="Account" width={user ? 'wide' : 'narrow'} bodyKey={user?.id} back={back}>
      {loading ? <PageLoading label="Loading account…" onRetry={refresh} /> : (
        <>
          {user ? <Profile user={user} /> : <SignIn onSignedIn={back} />}
          <AppSettings />
        </>
      )}
    </Page>
  );
}

function SignIn({ onSignedIn }: { onSignedIn?: () => void }) {
  const { setUser } = useAuth();
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [username, setUsername] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const registering = mode === 'register';

  async function onAuth(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = registering
        ? await authApi.register({
            username: username.trim(),
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            ...(email.trim() ? { email: email.trim() } : {}),
            password,
          })
        : await authApi.login(username.trim(), password);
      setUser(res.user);
      onSignedIn?.();
    } catch (err) {
      setError(toUserMessage(err, registering ? 'Could not create account' : 'Could not sign in'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={cn(card, stack, 'shrink-0 phone-land:py-2')} onSubmit={onAuth} onChange={() => setError(null)}>
      <SegmentedControl
        label="Account access"
        options={modes}
        value={mode}
        disabled={busy}
        onChange={(next) => {
          if (next === mode) return;
          setMode(next);
          setPassword('');
          setError(null);
        }}
      />
      {registering && (
        <>
          <div className={grid2}>
            <TextField
              label="First name"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              maxLength={50}
              autoComplete="given-name"
              required
            />
            <TextField
              label="Last name"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              maxLength={50}
              autoComplete="family-name"
              required
            />
          </div>
          <TextField
            label="Email"
            placeholder="Optional"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={254}
            autoComplete="email"
          />
        </>
      )}
      <div className={cn(stack, 'phone-land:grid phone-land:grid-cols-2')}>
        <TextField
          label={registering ? 'Username' : 'Username or email'}
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          maxLength={registering ? 32 : 254}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
        />
        <TextField
          label="Password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          maxLength={200}
          autoComplete={registering ? 'new-password' : 'current-password'}
          required
        />
      </div>
      {error && <Notice reveal>{error}</Notice>}
      <Button
        type="submit"
        kind="primary"
        block
        disabled={busy || !username.trim() || !password || (registering && (!firstName.trim() || !lastName.trim()))}
      >
        {registering ? (busy ? 'Creating…' : 'Create account') : (busy ? 'Signing in…' : 'Sign in')}
        <ArrowRight size={18} aria-hidden />
      </Button>
    </form>
  );
}

function Profile({ user }: { user: AuthUser }) {
  const { setUser } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const personal = usePageData(authApi.myStats, 'Could not load your stats');
  const overall = usePageData(api.getStats, 'Could not load your rank');
  const claims = usePageData(authApi.claimable, 'Could not load games to claim');
  const stats = personal.data?.stats;
  const claimable = claims.data;
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [updated, setUpdated] = useState(false);

  const rank = useMemo(() => {
    if (!overall.data) return null;
    const { players, games } = overall.data;
    const ranked = rankBestPlayers(playersForRange(players, games, 'all'));
    const index = ranked.findIndex(({ player }) => player.userId
      ? player.userId === user.id
      : player.name === accountDisplayName(user));
    return index < 0 ? null : { place: index + 1, rating: ranked[index].rating };
  }, [overall.data, user]);

  async function onLogout() {
    setError(null);
    setUpdated(false);
    setBusy(true);
    try {
      await authApi.logout();
      setUser(null);
    } catch (err) {
      setError(toUserMessage(err, 'Could not sign out'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid shrink-0 items-start gap-4 tablet:grid-cols-2 desktop:gap-6">
      <Panel>
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-full bg-mint font-display text-xl font-semibold text-accent">
            {user.firstName[0]}{user.lastName[0]}
          </span>
          <div className="min-w-0 flex-1 wrap-anywhere">
            <h2 className="font-display text-2xl tracking-tight">{accountDisplayName(user)}</h2>
            <p className={hint}>@{user.username}</p>
            {user.email && <p className={hint}>{user.email}</p>}
          </div>
        </div>
        {rank && (
          <div className="flex items-center justify-between rounded-btn bg-mint px-3 py-2 font-650 text-accent-hover">
            <span>Rank #{rank.place}</span>
            <span>Rating {rank.rating}</span>
          </div>
        )}
        {overall.error && <RetryNotice onRetry={overall.refresh}>{overall.error}</RetryNotice>}
        {error && <Notice reveal>{error}</Notice>}
        {updated && <Notice tone="success" reveal>Password updated.</Notice>}
        <div className="flex flex-wrap gap-1.5 border-t border-line pt-2">
          <Button
            kind="ghost"
            size="sm"
            disabled={busy}
            onClick={() => {
              setUpdated(false);
              setPasswordOpen(true);
            }}
          >
            <KeyRound size={17} aria-hidden /> Change password
          </Button>
          <Button size="sm" kind="ghost" disabled={busy} onClick={onLogout}>
            <LogOut size={17} aria-hidden /> {busy ? 'Signing out…' : 'Sign out'}
          </Button>
        </div>
      </Panel>
      <div className={stack}>
        <SectionHeading action={<ButtonLink to="/stats" kind="ghost" size="sm">Full stats <ArrowRight size={16} aria-hidden /></ButtonLink>}>
          Your stats
        </SectionHeading>
        {personal.error && <RetryNotice onRetry={personal.refresh}>{personal.error}</RetryNotice>}
        {!personal.error && !personal.data && <PageLoading label="Loading your stats…" onRetry={personal.refresh} />}
        {stats === null && <p className={hint}>Claim a completed game to see your stats.</p>}
        {stats && (
          <div className={cn(grid2, 'desktop:grid-cols-3')}>
            <Metric label="Games" value={stats.gamesCompleted} />
            <Metric label="Wins" value={stats.wins} />
            <Metric label="Podiums" value={stats.podium} />
            <Metric label="Win rate" value={stats.winRate == null ? '—' : `${stats.winRate}%`} />
            <Metric label="Avg. score" value={stats.avgScore ?? '—'} />
            <Metric label="Bid accuracy" value={stats.bidAccuracy == null ? '—' : `${stats.bidAccuracy}%`} />
          </div>
        )}
        {claims.error && <RetryNotice onRetry={claims.refresh}>{claims.error}</RetryNotice>}
        {!claims.error && !claimable && <PageLoading label="Looking for games…" onRetry={claims.refresh} />}
        {claimable && claimable.length > 0 && (
          <section className={stackSm}>
            <SectionHeading action={<ButtonLink size="sm" to="/account/claimable">Select games</ButtonLink>}>
              Claim games
            </SectionHeading>
            <div className={list}>
              {claimable.slice(0, CLAIM_PREVIEW).map((game) => (
                <ClaimableGameCard key={game.id} game={game} user={user} />
              ))}
            </div>
          </section>
        )}
      </div>
      {passwordOpen && (
        <PasswordDialog
          onClose={() => setPasswordOpen(false)}
          onSaved={() => {
            setPasswordOpen(false);
            setUpdated(true);
          }}
        />
      )}
    </div>
  );
}

function PasswordDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { setUser, refresh } = useAuth();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await authApi.update({ password });
      setUser(res.user);
      onSaved();
      await refresh();
    } catch (err) {
      setError(toUserMessage(err, 'Could not change password'));
      setBusy(false);
    }
  }

  return (
    <Dialog title="Change password" busy={busy} onClose={onClose}>
      <form className={stack} onSubmit={save}>
        <TextField
          label="New password"
          type="password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setError(null);
          }}
          maxLength={200}
          autoComplete="new-password"
          required
        />
        {error && <Notice reveal>{error}</Notice>}
        <Button type="submit" kind="primary" block disabled={busy || !password}>
          {busy ? 'Updating…' : 'Update password'}
        </Button>
      </form>
    </Dialog>
  );
}

function AppSettings() {
  const update = usePwaUpdate();
  const [busy, setBusy] = useState<'check' | 'clear' | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const available = update.status === 'available';
  const updating = update.status === 'updating';
  const label = updating ? 'Updating…' : available ? 'Install update'
    : busy === 'check' ? 'Checking…' : 'Check for updates';

  async function checkUpdate() {
    setError(null);
    setMessage(null);
    if (available) {
      applyAppUpdate();
      return;
    }
    setBusy('check');
    try {
      const result = await checkForAppUpdate({ force: true });
      if (!result.ok) setError(result.message);
      else if (result.status !== 'available') setMessage('You have the latest version.');
    } catch (e) {
      setError(toUserMessage(e, 'Could not check for updates'));
    } finally {
      setBusy(null);
    }
  }

  async function clearCache() {
    setError(null);
    setMessage(null);
    setBusy('clear');
    try {
      await clearLocalGameCache();
      setMessage('Local game cache cleared.');
    } catch (e) {
      setError(toUserMessage(e, 'Could not clear the game cache'));
    } finally {
      setBusy(null);
      setConfirmClear(false);
    }
  }

  return (
    <Disclosure title="App settings" icon={Settings2}>
      {error && <Notice reveal>{error}</Notice>}
      {message && <Notice tone="success" reveal>{message}</Notice>}
      <div className="grid gap-2 tablet:grid-cols-2">
        <Button kind={available ? 'primary' : 'default'} disabled={!!busy || updating} onClick={checkUpdate}>
          <CloudDownload size={18} aria-hidden /> {label}
        </Button>
        <Button disabled={!!busy || updating} onClick={() => setConfirmClear(true)}>
          <Trash2 size={17} aria-hidden /> Clear game cache
        </Button>
      </div>
      {confirmClear && (
        <Dialog title="Clear game cache?" onClose={() => setConfirmClear(false)} busy={!!busy}>
          <p>This removes saved copies from this device. You’ll need a connection to load them again.</p>
          <Button kind="danger" disabled={!!busy} onClick={clearCache}>{busy ? 'Clearing…' : 'Clear cache'}</Button>
        </Dialog>
      )}
    </Disclosure>
  );
}
