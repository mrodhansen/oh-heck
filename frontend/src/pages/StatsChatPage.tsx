import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  api,
  type StatsChatSummary,
  type StatsChatThreadDetail,
} from '../api';
import { formatRateLimitNotice, toUserMessage } from '../api/errors';
import { ChatMarkdown } from '../components/ChatMarkdown';
import { ToastNotice } from '../components/ToastNotice';
import { useAuth } from '../useAuth';
import {
  banner,
  btnClass,
  card,
  cn,
  empty,
  fillCenter,
  hint,
  iconBtn,
  muted,
  pageFit,
  pageFitBody,
  pageFitHeader,
  pageHeader,
  pageTitle,
  row,
  stack,
  stackSm,
} from '../ui';
import {
  extractStoredRateLimitNotice,
  formatChatTimestamp,
  stripStoredErrorPrefix,
  upsertThreadSummary,
  type StatsChatMessage,
} from './statsChatStorage';

const ACTIVE_POLL_MS = 1_500;
const BACKGROUND_LIST_POLL_MS = 2_500;

function NewChatIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.375 2.625a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4Z" />
    </svg>
  );
}

function ChevronDownIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn(
        'shrink-0 text-muted transition-transform duration-150',
        open && 'rotate-180',
      )}
      aria-hidden
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function StatsChatPage() {
  const { user, loading: authLoading } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedThreadId = searchParams.get('chat');
  const explicitNew = searchParams.get('new') === '1';

  const [threads, setThreads] = useState<StatsChatSummary[]>([]);
  const [threadsLoaded, setThreadsLoaded] = useState(false);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [threadsError, setThreadsError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [threadDetail, setThreadDetail] =
    useState<StatsChatThreadDetail | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const skipNextFetchForIdRef = useRef<string | null>(null);

  const messages = threadDetail?.messages ?? [];
  const isThinking = threadDetail?.status === 'thinking';
  const isFailed = threadDetail?.status === 'failed';
  const hasOtherThinking = threads.some(
    (t) => t.status === 'thinking' && t.id !== requestedThreadId,
  );

  // Load saved past chats for the signed-in user.
  useEffect(() => {
    if (!user) {
      setThreads([]);
      setThreadsLoaded(false);
      setThreadsError(null);
      setThreadsLoading(false);
      setThreadDetail(null);
      return;
    }
    let alive = true;
    setThreadsLoading(true);
    setThreadsError(null);
    api
      .listStatsChats()
      .then((list) => {
        if (!alive) return;
        setThreads(list);
        setThreadsLoaded(true);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setThreadsError(toUserMessage(err, 'Could not load past chats'));
        setThreadsLoaded(true);
      })
      .finally(() => {
        if (alive) setThreadsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [user]);

  // When returning to /stats/chat with no explicit ?chat= or ?new=1, reopen
  // any currently thinking chat (or the most recent chat) automatically.
  useEffect(() => {
    if (!user || !threadsLoaded) return;
    if (requestedThreadId || explicitNew) return;
    if (threads.length === 0) return;
    const target =
      threads.find((t) => t.status === 'thinking') ?? threads[0]!;
    setSearchParams({ chat: target.id }, { replace: true });
  }, [user, threadsLoaded, requestedThreadId, explicitNew, threads, setSearchParams]);

  // Load the selected thread (?chat=<id>) or clear for a blank new chat.
  useEffect(() => {
    if (!user) return;
    if (!requestedThreadId) {
      skipNextFetchForIdRef.current = null;
      setThreadDetail(null);
      setThreadLoading(false);
      setActionError(null);
      return;
    }
    if (skipNextFetchForIdRef.current === requestedThreadId) {
      skipNextFetchForIdRef.current = null;
      return;
    }

    let alive = true;
    setThreadLoading(true);
    setActionError(null);
    api
      .getStatsChat(requestedThreadId)
      .then((detail) => {
        if (!alive) return;
        setThreadDetail(detail);
        setThreads((prev) => upsertThreadSummary(prev, detail));
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setThreadDetail(null);
        setActionError(toUserMessage(err, 'Could not load this chat'));
      })
      .finally(() => {
        if (alive) setThreadLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [user, requestedThreadId]);

  // Poll the active thread while it is thinking on the server.
  useEffect(() => {
    if (!user || !requestedThreadId || !isThinking) return;
    let alive = true;
    let timerId: number | undefined;

    const poll = () => {
      timerId = window.setTimeout(async () => {
        if (!alive) return;
        try {
          const detail = await api.getStatsChat(requestedThreadId);
          if (!alive) return;
          setThreadDetail(detail);
          setThreads((prev) => upsertThreadSummary(prev, detail));
          if (detail.status === 'thinking') {
            poll();
          } else if (detail.status === 'failed') {
            const limitNotice = extractStoredRateLimitNotice(detail.lastError);
            if (limitNotice) setToast(limitNotice);
          }
        } catch {
          if (alive) poll();
        }
      }, ACTIVE_POLL_MS);
    };

    poll();
    return () => {
      alive = false;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [user, requestedThreadId, isThinking]);

  // Poll the chat list when any background thread is still thinking.
  useEffect(() => {
    if (!user || !hasOtherThinking) return;
    let alive = true;
    const intervalId = window.setInterval(async () => {
      try {
        const list = await api.listStatsChats();
        if (alive) setThreads(list);
      } catch {
        /* ignore transient poll error */
      }
    }, BACKGROUND_LIST_POLL_MS);

    return () => {
      alive = false;
      window.clearInterval(intervalId);
    };
  }, [user, hasOtherThinking]);

  useEffect(() => {
    if (!historyOpen) return;
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') setHistoryOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [historyOpen]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isThinking, isFailed, actionError]);

  async function sendQuestion(rawText: string) {
    const question = rawText.trim();
    if (!question || submitting || isThinking || threadLoading || !user) return;

    const activeThreadId = requestedThreadId ?? undefined;

    setDraft('');
    setActionError(null);
    setHistoryOpen(false);
    setSubmitting(true);

    try {
      const detail = await api.askStatsChat({
        threadId: activeThreadId,
        message: question,
      });
      setThreadDetail(detail);
      setThreads((prev) => upsertThreadSummary(prev, detail));
      if (requestedThreadId !== detail.id) {
        skipNextFetchForIdRef.current = detail.id;
        setSearchParams({ chat: detail.id }, { replace: true });
      }
    } catch (err: unknown) {
      setDraft(question);
      const limitNotice = formatRateLimitNotice(err, 'the chat');
      if (limitNotice) {
        setToast(limitNotice);
      } else {
        setActionError(toUserMessage(err, 'Could not send that stats question'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStopOrDismiss() {
    if (!threadDetail || stopping) return;
    setStopping(true);
    setActionError(null);
    try {
      const res = await api.cancelStatsChat(threadDetail.id);
      if (res.cancelledMessage && !draft.trim()) {
        setDraft(res.cancelledMessage);
      }
      if (res.deletedThread) {
        setThreads((prev) => prev.filter((t) => t.id !== threadDetail.id));
        skipNextFetchForIdRef.current = null;
        setThreadDetail(null);
        setSearchParams({ new: '1' }, { replace: true });
      } else if (res.thread) {
        setThreadDetail(res.thread);
        setThreads((prev) => upsertThreadSummary(prev, res.thread!));
      }
    } catch (err: unknown) {
      setActionError(toUserMessage(err, 'Could not stop this chat'));
    } finally {
      setStopping(false);
    }
  }

  async function handleRetry() {
    if (!threadDetail || submitting) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const detail = await api.retryStatsChat(threadDetail.id);
      setThreadDetail(detail);
      setThreads((prev) => upsertThreadSummary(prev, detail));
    } catch (err: unknown) {
      const limitNotice = formatRateLimitNotice(err, 'the chat');
      if (limitNotice) {
        setToast(limitNotice);
      } else {
        setActionError(toUserMessage(err, 'Could not retry this chat'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleNewChat() {
    setHistoryOpen(false);
    skipNextFetchForIdRef.current = null;
    setThreadDetail(null);
    setActionError(null);
    setSearchParams({ new: '1' }, { replace: false });
  }

  function handleSelectThread(threadId: string) {
    setHistoryOpen(false);
    if (threadId === requestedThreadId) return;
    setSearchParams({ chat: threadId }, { replace: false });
  }

  async function handleDeleteThread(threadId: string) {
    if (deletingId) return;
    setDeletingId(threadId);
    setThreadsError(null);
    try {
      await api.deleteStatsChat(threadId);
      setThreads((prev) => prev.filter((t) => t.id !== threadId));
      if (requestedThreadId === threadId) {
        skipNextFetchForIdRef.current = null;
        setThreadDetail(null);
        setActionError(null);
        setSearchParams({ new: '1' }, { replace: true });
      }
    } catch (err: unknown) {
      setThreadsError(toUserMessage(err, 'Could not delete chat'));
    } finally {
      setDeletingId(null);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendQuestion(draft);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!submitting && !isThinking && !threadLoading && draft.trim()) {
        void sendQuestion(draft);
      }
    }
  }

  if (authLoading) {
    return (
      <div className={pageFit}>
        <div className={cn(empty, fillCenter)} role="status">
          Loading…
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className={pageFit}>
        <div className={pageFitHeader}>
          <div className={cn(pageHeader, 'items-center')}>
            <h2 className={pageTitle}>Stats Chat</h2>
            <Link
              to="/stats"
              className={btnClass({ kind: 'ghost', size: 'sm' })}
            >
              ← Stats
            </Link>
          </div>
        </div>
        <div className={cn(pageFitBody, stack)}>
          <div className={cn(card, stackSm)}>
            <p className="m-0 text-btn text-grey-800">
              Sign in to ask questions about game stats.
            </p>
            <p className={cn(hint, 'm-0')}>
              Stats Chat runs read-only database queries to answer questions
              about games, players, bids, and burns.
            </p>
            <div className={row}>
              <Link
                to="/account"
                className={btnClass({ kind: 'primary', size: 'sm' })}
              >
                Sign in
              </Link>
              <Link
                to="/stats"
                className={btnClass({ kind: 'ghost', size: 'sm' })}
              >
                Back to Stats
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const activeThread = requestedThreadId
    ? threads.find((t) => t.id === requestedThreadId) ?? null
    : null;
  const chatTitle =
    activeThread?.title ??
    (requestedThreadId ? threadDetail?.title ?? null : null) ??
    'New chat';

  const composerBusy = submitting || isThinking;

  return (
    <div className={pageFit}>
      <ToastNotice message={toast} onClose={() => setToast(null)} />
      <div className={pageFitHeader}>
        <div className={cn(pageHeader, 'relative items-center')}>
          <div className={cn(row, 'min-w-0 flex-1 gap-1.5')}>
            <Link
              to="/stats"
              className={cn(
                btnClass({ kind: 'ghost', size: 'sm' }),
                'shrink-0 pl-0',
              )}
            >
              ← Stats
            </Link>
            <button
              type="button"
              aria-expanded={historyOpen}
              aria-haspopup="true"
              onClick={() => setHistoryOpen((v) => !v)}
              className="inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-btn border-0 bg-transparent px-2 py-1 text-left hover:bg-sand-100 focus:outline-none"
            >
              <span className={cn(pageTitle, 'truncate')}>{chatTitle}</span>
              <ChevronDownIcon open={historyOpen} />
            </button>
          </div>

          <button
            type="button"
            aria-label="New chat"
            title="New chat"
            onClick={handleNewChat}
            className={cn(iconBtn, 'size-9 hover:border-grey-600')}
          >
            <NewChatIcon />
          </button>

          {historyOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setHistoryOpen(false)}
                aria-hidden
              />
              <div
                role="dialog"
                aria-label="Past chats"
                className="absolute top-full left-0 z-40 mt-1.5 flex max-h-80 w-full max-w-phone flex-col overflow-hidden rounded-card border border-line-strong bg-surface shadow-float"
              >
                <PastChatsList
                  threads={threads}
                  loading={threadsLoading}
                  error={threadsError}
                  activeId={requestedThreadId}
                  deletingId={deletingId}
                  onSelect={handleSelectThread}
                  onDelete={(id) => void handleDeleteThread(id)}
                />
              </div>
            </>
          )}
        </div>
      </div>

      <div className={cn(pageFitBody, stack, 'pb-2')}>
        {threadLoading && (
          <div
            className="inline-flex self-start items-center gap-2.5 rounded-card border border-line bg-surface px-3.5 py-2.5"
            role="status"
            aria-label="Loading chat"
          >
            <span
              className="size-4 shrink-0 animate-spin rounded-full border-2 border-sand-300 border-t-grey-800 motion-reduce:animate-none"
              aria-hidden
            />
            <span className="text-lede text-muted">Loading chat…</span>
          </div>
        )}

        {!threadLoading &&
          messages.map((msg) => <ChatMessageCard key={msg.id} message={msg} />)}

        {!threadLoading && (isThinking || submitting) && (
          <div
            className="inline-flex self-start items-center gap-2.5 rounded-card border border-line bg-surface px-3.5 py-2.5"
            role="status"
            aria-label="Thinking"
          >
            <span
              className="size-4 shrink-0 animate-spin rounded-full border-2 border-sand-300 border-t-grey-800 motion-reduce:animate-none"
              aria-hidden
            />
            <span className="text-lede text-muted">Thinking…</span>
          </div>
        )}

        {!threadLoading && isFailed && threadDetail && (
          <div
            className={cn(
              banner,
              'flex flex-wrap items-center justify-between gap-2',
            )}
          >
            <span role="alert" className="min-w-0 flex-1">
              {extractStoredRateLimitNotice(threadDetail.lastError) ??
                stripStoredErrorPrefix(threadDetail.lastError) ??
                'Could not answer that stats question'}
            </span>
            <div className={cn(row, 'gap-1.5')}>
              <button
                type="button"
                className={btnClass({ kind: 'default', size: 'sm' })}
                disabled={submitting || stopping}
                onClick={() => void handleRetry()}
              >
                Retry
              </button>
              <button
                type="button"
                className={btnClass({ kind: 'ghost', size: 'sm' })}
                disabled={submitting || stopping}
                onClick={() => void handleStopOrDismiss()}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {actionError && (
          <div
            className={cn(
              banner,
              'flex flex-wrap items-center justify-between gap-2',
            )}
          >
            <span role="alert" className="min-w-0 flex-1">
              {actionError}
            </span>
            <button
              type="button"
              className={btnClass({ kind: 'ghost', size: 'sm' })}
              onClick={() => setActionError(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex shrink-0 items-end gap-2 border-t border-line pt-2.5"
      >
        <label className="sr-only" htmlFor="stats-chat-input">
          Ask a question about stats
        </label>
        <textarea
          id="stats-chat-input"
          rows={2}
          value={draft}
          disabled={composerBusy || threadLoading}
          maxLength={1500}
          placeholder="Ask about burns, win rates, players, or rounds…"
          className="min-h-tap max-h-28 flex-1 py-2.5 text-btn focus:outline-none"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        {isThinking ? (
          <button
            type="button"
            className={btnClass({ kind: 'default' })}
            disabled={stopping}
            onClick={() => void handleStopOrDismiss()}
          >
            Stop
          </button>
        ) : (
          <button
            type="submit"
            className={btnClass({ kind: 'primary' })}
            disabled={submitting || threadLoading || !draft.trim()}
          >
            Ask
          </button>
        )}
      </form>
    </div>
  );
}

function PastChatsList({
  threads,
  loading,
  error,
  activeId,
  deletingId,
  onSelect,
  onDelete,
}: {
  threads: StatsChatSummary[];
  loading: boolean;
  error: string | null;
  activeId: string | null;
  deletingId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-surface">
      {error && <div className={cn(banner, 'm-2 text-hint')}>{error}</div>}
      {loading && threads.length === 0 ? (
        <p className={cn(hint, 'm-0 p-3 text-center')}>Loading chats…</p>
      ) : threads.length === 0 ? (
        <p className={cn(hint, 'm-0 p-3 text-center')}>No saved chats yet.</p>
      ) : (
        threads.map((t) => {
          const active = t.id === activeId;
          const dateStr = formatChatTimestamp(t.updatedAt);
          return (
            <div
              key={t.id}
              className={cn(
                'flex items-center gap-1 border-b border-line last:border-b-0',
                active ? 'bg-sand-100' : 'bg-surface hover:bg-sand-50',
              )}
            >
              <button
                type="button"
                onClick={() => onSelect(t.id)}
                className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 border-0 bg-transparent px-3 py-2.5 text-left"
              >
                <span
                  className={cn(
                    'truncate text-lede text-grey-900',
                    active ? 'font-semibold' : 'font-medium',
                  )}
                >
                  {t.title}
                </span>
                <span className="inline-flex items-center gap-1.5 text-kicker text-muted">
                  {t.status === 'thinking' ? (
                    <>
                      <span
                        className="size-3 shrink-0 animate-spin rounded-full border-2 border-sand-300 border-t-grey-800 motion-reduce:animate-none"
                        aria-hidden
                      />
                      <span>Thinking…</span>
                    </>
                  ) : t.status === 'failed' ? (
                    <span className="text-danger">
                      {dateStr ? `${dateStr} · ` : ''}Failed
                    </span>
                  ) : (
                    <span>
                      {dateStr ? `${dateStr} · ` : ''}
                      {t.messageCount}{' '}
                      {t.messageCount === 1 ? 'message' : 'messages'}
                    </span>
                  )}
                </span>
              </button>
              <button
                type="button"
                disabled={deletingId === t.id}
                aria-label={`Delete ${t.title}`}
                title="Delete chat"
                onClick={() => onDelete(t.id)}
                className="mr-1.5 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-btn border-0 bg-transparent text-muted hover:bg-sand-200 hover:text-danger disabled:opacity-40"
              >
                ×
              </button>
            </div>
          );
        })
      )}
    </div>
  );
}

function ChatMessageCard({ message }: { message: StatsChatMessage }) {
  const [showSteps, setShowSteps] = useState(false);

  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-xl whitespace-pre-wrap rounded-card bg-grey-800 px-3.5 py-2.5 text-btn text-sand-50">
          {message.content}
        </div>
      </div>
    );
  }

  const steps = message.steps ?? [];

  return (
    <article className={cn(card, stackSm)}>
      <ChatMarkdown content={message.content} />
      {steps.length > 0 && (
        <div className="border-t border-line pt-2">
          <button
            type="button"
            className={cn(
              btnClass({ kind: 'ghost', size: 'sm' }),
              'min-h-0 px-0 py-1 text-kicker font-medium text-muted',
            )}
            aria-expanded={showSteps}
            onClick={() => setShowSteps((v) => !v)}
          >
            {showSteps ? 'Hide query' : 'Show query'}
          </button>
          {showSteps && (
            <div className={cn(stackSm, 'mt-2')}>
              {steps.map((step, idx) => (
                <div
                  key={idx}
                  className="flex flex-col gap-1.5 rounded-btn border border-line bg-sand-50 p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-kicker">
                    <span className="font-semibold text-grey-800">
                      {idx + 1}. {step.purpose ?? step.tool}
                    </span>
                    <span className={step.error ? 'text-danger' : muted}>
                      {step.error
                        ? `Retried after error: ${step.error}`
                        : step.rowCount != null
                          ? `${step.rowCount} ${step.rowCount === 1 ? 'row' : 'rows'}${step.truncated ? ' (showing 100)' : ''}`
                          : 'Done'}
                    </span>
                  </div>
                  {step.sql && (
                    <pre className="m-0 overflow-x-auto rounded-btn border border-line bg-surface p-2 font-mono text-kicker leading-snug text-grey-800">
                      <code>{step.sql}</code>
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
