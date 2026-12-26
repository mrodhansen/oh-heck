import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import {
  authApi,
  claimSelectedGames,
  type AuthUser,
} from '../auth';
import { toUserMessage } from '../api/errors';
import { ClaimableGameCard } from '../components/ClaimableGameCard';
import { BlockedScreen } from '../components/BlockedScreen';
import { useAuth } from '../useAuth';
import { actionBar, Button, EmptyState, list, Notice, Page, RetryNotice } from '../ui';
import { usePageData } from './useSyncedData';

export function ClaimableGamesPage() {
  const { user, loading, refresh } = useAuth();
  if (loading) return <BlockedScreen title="Claim games" backTo="/account" loading onRetry={refresh} />;
  if (!user) return <Navigate to="/account" replace />;
  return <Claims key={user.id} user={user} />;
}

function Claims({ user }: { user: AuthUser }) {
  const { data, error: loadError, refresh, update } = usePageData(authApi.claimable, 'Could not load games to claim');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!data) {
    return <BlockedScreen title="Claim games" backTo="/account" loading={!loadError} message={loadError} onRetry={refresh} />;
  }
  const games = data;
  const ids = games.filter((game) => selected.has(game.id)).map((game) => game.id);
  const n = ids.length;
  const allOn = n > 0 && n === games.length;

  function toggle(gameId: string) {
    setError(null);
    setMessage(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(gameId)) next.delete(gameId);
      else next.add(gameId);
      return next;
    });
  }

  function toggleAll() {
    setError(null);
    setMessage(null);
    setSelected(allOn ? new Set() : new Set(games.map((g) => g.id)));
  }

  async function onClaim() {
    if (busy || n === 0) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      let remaining = games;
      const { claimedIds } = await claimSelectedGames(
        games,
        ids,
        user,
        (id) => {
          remaining = remaining.filter((game) => game.id !== id);
          update(remaining);
          setSelected((prev) => {
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
        },
      );
      setMessage(
        `Claimed ${claimedIds.length} game${claimedIds.length === 1 ? '' : 's'}.`,
      );
    } catch (err: unknown) {
      setError(toUserMessage(err, 'Could not claim games'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page
      title="Claim games"
      back="/account"
      error={error}
      footer={games.length > 0 && (
        <div className={actionBar}>
          <Button kind="ghost" disabled={busy} onClick={toggleAll}>
            {allOn ? 'Clear all' : 'Select all'}
          </Button>
          <Button
            kind="primary"
            className="flex-1"
            disabled={busy || n === 0}
            onClick={onClaim}
          >
            {busy ? 'Claiming…' : n === 0 ? 'Claim games' : `Claim ${n} game${n === 1 ? '' : 's'}`}
          </Button>
        </div>
      )}
    >
      {message && <Notice tone="success" reveal>{message}</Notice>}
      {loadError && <RetryNotice onRetry={refresh}>{loadError}</RetryNotice>}
      {!loadError && games.length === 0 && (
        <EmptyState icon={CheckCircle2}>No games to claim.</EmptyState>
      )}
      {games.length > 0 && (
        <div className={list}>
          {games.map((game) => (
            <ClaimableGameCard
              key={game.id}
              game={game}
              user={user}
              selected={selected.has(game.id)}
              disabled={busy}
              onToggle={toggle}
            />
          ))}
        </div>
      )}
    </Page>
  );
}
