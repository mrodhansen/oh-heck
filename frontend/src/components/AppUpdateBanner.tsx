import {
  applyAppUpdate,
  dismissAppUpdate,
  type PwaUpdateState,
} from '../pwa/update';
import { usePwaUpdate } from '../usePwaUpdate';
import { btnClass, cn } from '../ui';

export function AppUpdateBannerView({
  state,
  onUpdate,
  onDismiss,
}: {
  state: PwaUpdateState;
  onUpdate: () => void;
  onDismiss: () => void;
}) {
  if (state.status === 'idle') return null;
  if (state.status === 'available' && state.dismissed) return null;

  const updating = state.status === 'updating';
  const tone = state.error
    ? 'border-banner-border bg-banner text-banner-fg'
    : 'border-banner-ok-border bg-banner-ok text-banner-ok-fg';
  const label = state.error
    ? state.error
    : updating
      ? 'Updating app…'
      : 'New version available';

  return (
    <div
      className={cn(
        'mb-2 flex shrink-0 items-center justify-between gap-2 rounded-btn border px-2.5 py-2 text-meta',
        tone,
      )}
      role="status"
      aria-live="polite"
    >
      <span className="min-w-0 flex-1 font-medium leading-snug">{label}</span>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          className={btnClass({ kind: 'primary', size: 'sm' })}
          disabled={updating}
          onClick={onUpdate}
        >
          {updating ? 'Updating…' : 'Update'}
        </button>
        {!updating && (
          <button
            type="button"
            className={btnClass({
              kind: 'ghost',
              size: 'sm',
              className: 'px-2 text-current',
            })}
            aria-label="Dismiss update notification"
            onClick={onDismiss}
          >
            ×
          </button>
        )}
      </div>
    </div>
  );
}

export function AppUpdateBanner() {
  const state = usePwaUpdate();
  return (
    <AppUpdateBannerView
      state={state}
      onUpdate={applyAppUpdate}
      onDismiss={dismissAppUpdate}
    />
  );
}
