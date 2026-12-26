import { useEffect, useState } from 'react';
import { useApiStatus, useOnline } from '../useOnline';
import {
  getLastSyncError,
  getPendingCount,
  onSyncChange,
  syncNow,
} from '../offline/sync';
import { CloudOff, RefreshCw } from 'lucide-react';
import { Button, cn, StatusBadge } from '../ui';
import { toUserMessage } from '../api/errors';

export function SyncStatus({ quiet, inGame }: { quiet?: boolean; inGame?: boolean }) {
  const apiStatus = useApiStatus();
  const online = useOnline();
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      setError(getLastSyncError());
      void getPendingCount().then((n) => {
        if (alive) setPending(n);
      }).catch((e: unknown) => {
        if (alive) setError(toUserMessage(e, 'Could not check pending changes'));
      });
    };
    refresh();
    const unsub = onSyncChange(refresh);
    return () => {
      alive = false;
      unsub();
    };
  }, [online]);

  const waking = apiStatus === 'waking' || apiStatus === 'unknown';
  if ((quiet || (online && !waking)) && pending === 0 && !error) return null;

  if (inGame && (!online || waking)) {
    const status = online ? 'Connecting…' : 'Offline';
    const summary = pending > 0 ? `${status} · ${pending} pending` : status;
    const Icon = online ? RefreshCw : CloudOff;
    return (
      <div role="status" title={summary} className="flex justify-center phone-land:col-start-2 phone-land:row-start-1">
        <StatusBadge tone="warning">
          <span className="phone-land:@max-lg:sr-only">{summary}</span>
          <span aria-hidden className="hidden items-center gap-1 phone-land:@max-lg:flex">
            <Icon size={15} />{pending > 0 && pending}
          </span>
        </StatusBadge>
      </div>
    );
  }

  const tone =
    !online || waking
      ? 'border-line bg-sand-100 text-grey-700'
      : error
        ? 'border-banner-border bg-banner text-banner-fg'
        : 'border-banner-ok-border bg-banner-ok text-banner-ok-fg';
  const label = !online
    ? pending > 0
      ? `Offline · ${pending} pending`
      : 'Offline · Saved on this device'
    : waking
      ? pending > 0
        ? `Connecting… ${pending} saved locally`
        : 'Connecting… Local play available'
      : error
        ? `Sync failed · ${error}`
        : `Syncing ${pending} change${pending === 1 ? '' : 's'}…`;

  return (
    <div
      className={cn(
        'mx-1 mb-2 flex shrink-0 items-center justify-center gap-2 rounded-btn border px-3 py-2 text-meta phone-land:mb-1 phone-land:py-1',
        tone,
      )}
      role="status"
    >
      {online ? <RefreshCw size={15} aria-hidden className="shrink-0" /> : <CloudOff size={16} aria-hidden className="shrink-0" />}
      <span className="min-w-0 wrap-anywhere">{label}</span>
      {online && !waking && (pending > 0 || error) && (
        <Button
          kind="ghost"
          size="sm"
          disabled={syncing}
          onClick={() => {
            setSyncing(true);
            void syncNow()
              .catch((e: unknown) => setError(toUserMessage(e, 'Could not sync')))
              .finally(() => setSyncing(false));
          }}
        >
          {syncing ? 'Retrying…' : 'Retry'}
        </Button>
      )}
    </div>
  );
}
