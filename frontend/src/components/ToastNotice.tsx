import { useEffect } from 'react';

const AUTO_DISMISS_MS = 8_000;

export function ToastNotice({
  message,
  onClose,
}: {
  message: string | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!message) return;
    const id = window.setTimeout(onClose, AUTO_DISMISS_MS);
    return () => window.clearTimeout(id);
  }, [message, onClose]);

  if (!message) return null;

  return (
    <div
      className="fixed top-4 right-4 left-4 z-50 mx-auto flex max-w-phone items-start justify-between gap-2.5 rounded-card border border-banner-warn-border bg-banner-warn px-3.5 py-2.5 text-lede text-warn shadow-float"
      role="status"
      aria-live="polite"
    >
      <span className="min-w-0 flex-1">{message}</span>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={onClose}
        className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-btn border-0 bg-transparent text-lg leading-none text-warn hover:bg-sand-200"
      >
        ×
      </button>
    </div>
  );
}
