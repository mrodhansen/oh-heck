import type {
  StatsChatSavedMessage,
  StatsChatSummary,
  StatsChatThreadDetail,
} from '../api';
import { formatResetAtNotice } from '../api/errors';

export type StatsChatMessage = StatsChatSavedMessage;

const STORED_RESET_RE = /^\[resetAt:([^\]]+)\]\s*(.*)$/;

export function extractStoredRateLimitNotice(
  lastError: string | null,
  now = new Date(),
): string | null {
  if (!lastError) return null;
  const match = STORED_RESET_RE.exec(lastError);
  if (!match) return null;
  const resetAt = new Date(match[1]!.trim());
  if (Number.isNaN(resetAt.getTime())) return null;
  return formatResetAtNotice(resetAt, 'the chat', now);
}

export function stripStoredErrorPrefix(lastError: string | null): string | null {
  if (!lastError) return null;
  const match = STORED_RESET_RE.exec(lastError);
  if (!match) return lastError;
  return match[2]?.trim() || null;
}

export function upsertThreadSummary(
  list: StatsChatSummary[],
  detail: StatsChatThreadDetail,
): StatsChatSummary[] {
  const next: StatsChatSummary = {
    id: detail.id,
    title: detail.title,
    status: detail.status,
    lastError: detail.lastError,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
    messageCount: detail.messages.length,
  };
  return [next, ...list.filter((t) => t.id !== detail.id)].sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
  );
}

export function formatChatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}
