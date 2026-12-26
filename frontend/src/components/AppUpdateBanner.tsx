import {
  applyAppUpdate,
  dismissAppUpdate,
  type PwaUpdateState,
} from '../pwa/update';
import { usePwaUpdate } from '../usePwaUpdate';
import { X } from 'lucide-react';
import { Button, IconButton, Notice } from '../ui';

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
  const label = state.error
    ? state.error
    : updating
      ? 'Updating app…'
      : 'New version available';

  return (
    <div className="mx-1 mb-2 shrink-0">
      <Notice
        tone={state.error ? 'error' : 'success'}
        action={
          <>
            <Button kind="primary" size="sm" disabled={updating} onClick={onUpdate}>
              {updating ? 'Updating…' : 'Update'}
            </Button>
            {!updating && (
              <IconButton plain icon={X} label="Dismiss update notification" onClick={onDismiss} />
            )}
          </>
        }
      >
        {label}
      </Notice>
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
