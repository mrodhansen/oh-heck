import { useEffect } from 'react';
import { X } from 'lucide-react';
import { IconButton, Notice } from '../ui';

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
    <div className="fixed top-game-top right-gutter-right left-gutter-left z-50 mx-auto max-w-phone rounded-btn shadow-float">
      <Notice
        tone="warning"
        action={<IconButton plain label="Dismiss notification" icon={X} onClick={onClose} />}
      >
        {message}
      </Notice>
    </div>
  );
}
