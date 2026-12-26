import { useCallback, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { IconButton } from './controls';
import { cn, stack } from './styles';

export function Dialog({
  title, children, onClose, busy = false, footer, wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const attachDialog = useCallback((node: HTMLDialogElement | null) => {
    // Close before removal so the browser returns focus to the opener.
    dialog.current?.close();
    dialog.current = node;
    node?.showModal();
  }, []);

  return (
    <dialog
      ref={attachDialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        if (!busy && event.target === event.currentTarget) onClose();
      }}
      className={cn(
        'fixed inset-0 mx-auto mt-auto mb-0 w-full max-w-full overflow-hidden rounded-t-3xl bg-surface text-ink shadow-float backdrop:bg-grey-900/45 forced-colors:border-2 modal:m-auto modal:rounded-2xl phone-land:right-gutter-right phone-land:left-gutter-left phone-land:m-auto phone-land:w-auto phone-land:rounded-2xl',
        wide ? 'modal:max-w-3xl' : 'modal:max-w-tablet',
      )}
    >
      <div className="flex max-h-modal flex-col px-5 pb-modal modal:px-6 phone-land:px-4 phone-land:pb-3">
        <div className="flex shrink-0 items-center justify-between gap-2 py-3 phone-land:py-1">
          <h2 className="font-display text-2xl tracking-tight phone-land:text-xl" id={titleId}>{title}</h2>
          <IconButton icon={X} label="Close" plain disabled={busy} onClick={onClose} />
        </div>
        <div className={cn(stack, '-mx-1 min-h-0 overflow-y-auto overscroll-contain p-1')}>
          {children}
        </div>
        {footer && <div className="mt-4 shrink-0 phone-land:mt-2">{footer}</div>}
      </div>
    </dialog>
  );
}
