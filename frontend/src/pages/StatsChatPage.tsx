import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Database, History, Sparkles, SquarePen, Trash2, X } from 'lucide-react';
import { api, type StatsChatSummary, type StatsChatThreadDetail } from '../api';
import { formatRateLimitNotice, toUserMessage } from '../api/errors';
import { ChatMarkdown } from '../components/ChatMarkdown';
import { signInLink, useAuth } from '../useAuth';
import { useApiStatus } from '../useOnline';
import {
  Button, ButtonLink, cn, Dialog, Disclosure, EmptyState, hint, IconButton, list,
  Loading, Notice, Page, PageLoading, Panel, row, selectionMark, stackSm, TextArea,
} from '../ui';
import {
  extractStoredRateLimitNotice, formatChatTimestamp, stripStoredErrorPrefix,
  upsertThreadSummary, type StatsChatMessage,
} from './statsChatStorage';

const ACTIVE_POLL_MS = 1_500;
const BACKGROUND_POLL_MS = 2_500;
// The server marks unfinished chats as failed after three minutes.
const MAX_WAIT_MS = 190_000;

export default function StatsChatPage() {
  const { user, loading, refresh } = useAuth();
  if (loading || !user) {
    return (
      <Page title="Stats chat" back="/stats">
        {loading ? <PageLoading label="Loading account…" onRetry={refresh} /> : (
          <EmptyState icon={Sparkles} action={<ButtonLink {...signInLink} kind="primary">Sign in</ButtonLink>}>
            Sign in to ask about games and players.
          </EmptyState>
        )}
      </Page>
    );
  }
  return <Chat key={user.id} />;
}

function Chat() {
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('chat');
  const newChat = params.get('new') === '1';
  const ready = useApiStatus() === 'ready';
  const [threads, setThreads] = useState<StatsChatSummary[] | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [detail, setDetail] = useState<StatsChatThreadDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [action, setAction] = useState<'send' | 'retry' | 'stop' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const active = detail?.id === selectedId ? detail : null;
  const thinking = active?.status === 'thinking';
  const failed = active?.status === 'failed';
  const loading = (!!selectedId && !active && !loadError)
    || (!selectedId && !newChat && !threads && !historyError);
  const busy = action !== null || deletingId !== null;
  const canAsk = ready && !loading && !busy && !thinking && !failed && !loadError;

  function showThread(next: StatsChatThreadDetail) {
    setDetail(next);
    setThreads((prev) => upsertThreadSummary(prev ?? [], next));
    setLoadError(null);
  }

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    let timer: number;
    const started = Date.now();
    setHistoryError(null);
    async function loadHistory() {
      try {
        const items = await api.listStatsChats();
        if (!alive) return;
        setThreads(items);
        if (items.some((t) => t.id !== selectedId && t.status === 'thinking')) {
          if (Date.now() - started >= MAX_WAIT_MS) {
            setHistoryError('Chat history stopped updating. Refresh to check for replies.');
            return;
          }
          timer = window.setTimeout(loadHistory, BACKGROUND_POLL_MS);
        }
      } catch (e) {
        if (alive) setHistoryError(toUserMessage(e, 'Could not load past chats'));
      }
    }
    void loadHistory();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [ready, selectedId, historyAttempt]);

  useEffect(() => {
    if (selectedId || newChat || !threads?.length) return;
    const first = threads.find((thread) => thread.status === 'thinking') ?? threads[0];
    setParams({ chat: first.id }, { replace: true });
  }, [threads, selectedId, newChat, setParams]);

  useEffect(() => {
    if (!ready || !selectedId || busy) return;
    const id = selectedId;
    let alive = true;
    let poll: number;
    setLoadError(null);
    const deadline = window.setTimeout(() => {
      alive = false;
      window.clearTimeout(poll);
      setLoadError('This is taking longer than expected. Check again or stop the question.');
    }, MAX_WAIT_MS);
    async function loadThread() {
      try {
        const next = await api.getStatsChat(id);
        if (!alive) return;
        showThread(next);
        if (next.status === 'thinking') {
          poll = window.setTimeout(loadThread, ACTIVE_POLL_MS);
        } else {
          window.clearTimeout(deadline);
        }
      } catch (e) {
        if (!alive) return;
        window.clearTimeout(deadline);
        setLoadError(toUserMessage(e, 'Could not load this chat'));
      }
    }
    void loadThread();
    return () => {
      alive = false;
      window.clearTimeout(poll);
      window.clearTimeout(deadline);
    };
  }, [ready, selectedId, attempt, busy]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [active?.messages.length, selectedId, thinking, failed, actionError, loadError]);

  function select(id: string | null, replace = false) {
    setHistoryOpen(false);
    setActionError(null);
    setLoadError(null);
    if (!id || id !== selectedId) setDetail(null);
    setParams(id ? { chat: id } : { new: '1' }, { replace });
  }

  async function ask(event: FormEvent) {
    event.preventDefault();
    const message = draft.trim();
    if (!canAsk || !message) return;
    setAction('send');
    setActionError(null);
    try {
      const next = await api.askStatsChat({ threadId: selectedId ?? undefined, message });
      setDraft('');
      showThread(next);
      if (next.id !== selectedId) setParams({ chat: next.id }, { replace: true });
    } catch (e) {
      setActionError(formatRateLimitNotice(e, 'the chat') ?? toUserMessage(e, 'Could not send your question'));
    } finally {
      setAction(null);
    }
  }

  async function retry() {
    if (!active || busy) return;
    setAction('retry');
    setActionError(null);
    try {
      showThread(await api.retryStatsChat(active.id));
    } catch (e) {
      setActionError(formatRateLimitNotice(e, 'the chat') ?? toUserMessage(e, 'Could not retry your question'));
    } finally {
      setAction(null);
    }
  }

  async function stop() {
    if (!active || busy) return;
    setAction('stop');
    setActionError(null);
    try {
      const result = await api.cancelStatsChat(active.id);
      if (result.cancelledMessage && !draft.trim()) setDraft(result.cancelledMessage);
      if (result.deletedThread) {
        remove(active.id);
      } else if (result.thread) {
        showThread(result.thread);
      } else {
        setActionError('Could not confirm that the question stopped.');
      }
    } catch (e) {
      setActionError(toUserMessage(e, 'Could not stop this chat'));
    } finally {
      setAction(null);
    }
  }

  function remove(id: string) {
    setThreads((prev) => prev && prev.filter((item) => item.id !== id));
    if (id === selectedId) select(null, true);
  }

  async function deleteChat(id: string) {
    if (busy) return;
    setDeletingId(id);
    setHistoryError(null);
    try {
      await api.deleteStatsChat(id);
      remove(id);
    } catch (e) {
      setHistoryError(toUserMessage(e, 'Could not delete chat'));
    } finally {
      setDeletingId(null);
    }
  }

  function refreshHistory() {
    setHistoryError(null);
    setHistoryAttempt((value) => value + 1);
  }

  function refreshThread() {
    setAttempt((value) => value + 1);
  }

  const title = active?.title ?? threads?.find((item) => item.id === selectedId)?.title ?? 'Stats chat';
  const historyNotice = historyError && (
    <Notice action={<Button size="sm" onClick={refreshHistory}>Refresh</Button>}>{historyError}</Notice>
  );

  return (
    <Page
      title={title}
      back="/stats"
      width="wide"
      actions={
        <div className="flex gap-1.5">
          <IconButton
            icon={History}
            label="Past chats"
            aria-haspopup="dialog"
            disabled={busy || !ready}
            onClick={() => setHistoryOpen(true)}
          />
          <IconButton icon={SquarePen} label="New chat" disabled={busy} onClick={() => select(null)} />
        </div>
      }
      footer={
        <form onSubmit={ask} className="flex shrink-0 items-end gap-2 p-1">
          <TextArea
            ref={input}
            aria-label="Ask a question about stats"
            rows={2}
            value={draft}
            disabled={!canAsk}
            maxLength={1500}
            placeholder="Ask about game stats…"
            className="min-h-tap flex-1 phone-land:h-tap"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) void ask(e);
            }}
          />
          {thinking ? (
            <Button key="stop" disabled={busy || !ready} onClick={stop}>{action === 'stop' ? 'Stopping…' : 'Stop'}</Button>
          ) : (
            <Button key="ask" type="submit" kind="primary" disabled={!canAsk || !draft.trim()}>Ask</Button>
          )}
        </form>
      }
    >
      {!ready && <Notice tone="warning">Connect to use stats chat.</Notice>}
      {ready && loading && (
        <PageLoading key={selectedId} label="Loading chat…" onRetry={selectedId ? refreshThread : refreshHistory} />
      )}
      {!historyOpen && historyNotice}
      {ready && !loading && !selectedId && !draft && (
        <div className="my-auto flex shrink-0 flex-col items-center gap-4 py-4 phone-land:gap-1.5 phone-land:py-1">
          <Sparkles size={28} aria-hidden className="text-accent phone-land:hidden" />
          <h2 className="text-center font-display text-2xl phone-land:text-lg">Ask about your games</h2>
          <div className="flex flex-wrap justify-center gap-2">
            {['Who wins most often?', 'What’s the highest score?', 'Who bids most accurately?'].map((prompt) => (
              <Button
                key={prompt}
                size="sm"
                onClick={() => { setDraft(prompt); input.current?.focus(); }}
              >
                {prompt}
              </Button>
            ))}
          </div>
        </div>
      )}
      {active?.messages.map((message) => <ChatMessage key={message.id} message={message} />)}
      {ready && !loadError && (thinking || action === 'send') && <Loading label="Thinking…" />}
      {failed && active && (
        <div className={stackSm}>
          <Notice>
            {extractStoredRateLimitNotice(active.lastError) ??
              stripStoredErrorPrefix(active.lastError) ?? 'Could not answer your question.'}
          </Notice>
          <div className={row}>
            <Button size="sm" disabled={busy || !ready} onClick={retry}>Retry</Button>
            <Button kind="ghost" size="sm" disabled={busy || !ready} onClick={stop}>Dismiss</Button>
          </div>
        </div>
      )}
      {loadError && (
        <Notice action={
          <Button size="sm" disabled={!ready} onClick={refreshThread}>Check again</Button>
        }>{loadError}</Notice>
      )}
      {actionError && (
        <Notice action={<IconButton icon={X} plain label="Dismiss" onClick={() => setActionError(null)} />}>
          {actionError}
        </Notice>
      )}
      <div ref={end} />
      {historyOpen && (
        <Dialog title="Past chats" busy={busy} onClose={() => setHistoryOpen(false)}>
          {historyNotice}
          {!threads && !historyError && <PageLoading label="Loading past chats…" onRetry={refreshHistory} />}
          {threads?.length === 0 && <p className={hint}>No saved chats yet.</p>}
          {threads && threads.length > 0 && (
            <div className={list}>
              {threads.map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    'flex items-center gap-1 border-b border-line pr-1 last:border-b-0',
                    selectedId === item.id && 'bg-mint',
                  )}
                >
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => select(item.id)}
                    aria-current={selectedId === item.id}
                    className="min-w-0 flex-1 cursor-pointer p-3 text-left focus-visible:-outline-offset-2"
                  >
                    <span className={cn('block truncate font-semibold', selectedId === item.id && selectionMark)}>{item.title}</span>
                    <span className="text-kicker text-grey-600">
                      {formatChatTimestamp(item.updatedAt)} · {item.status === 'thinking'
                        ? 'Thinking…' : item.status === 'failed'
                          ? 'Failed' : `${item.messageCount} ${item.messageCount === 1 ? 'message' : 'messages'}`}
                    </span>
                  </button>
                  <IconButton
                    plain
                    icon={Trash2}
                    label={`Delete ${item.title}`}
                    disabled={busy}
                    onClick={() => deleteChat(item.id)}
                  />
                </div>
              ))}
            </div>
          )}
        </Dialog>
      )}
    </Page>
  );
}

function ChatMessage({ message }: { message: StatsChatMessage }) {
  if (message.role === 'user') {
    return (
      <div className="max-w-xl shrink-0 self-end rounded-card bg-felt px-4 py-3 text-btn wrap-anywhere whitespace-pre-wrap text-card-face">
        {message.content}
      </div>
    );
  }

  return (
    <Panel className="wrap-anywhere">
      <ChatMarkdown content={message.content} />
      {message.steps.length > 0 && (
        <Disclosure title="Query details" icon={Database}>
          {message.steps.map((step, index) => (
            <div key={index} className={stackSm}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-meta">
                <span className="font-semibold">{index + 1}. {step.purpose ?? step.tool}</span>
                <span className={step.error ? 'text-danger' : 'text-muted'}>
                  {step.error
                    ? `Retried after error: ${step.error}`
                    : step.rowCount != null
                      ? `${step.rowCount} ${step.rowCount === 1 ? 'row' : 'rows'}${step.truncated ? ' (showing 100)' : ''}`
                      : 'Done'}
                </span>
              </div>
              {step.sql && (
                <pre className="rounded-btn bg-sand-50 p-3 font-mono text-kicker whitespace-pre-wrap">
                  <code>{step.sql}</code>
                </pre>
              )}
            </div>
          ))}
        </Disclosure>
      )}
    </Panel>
  );
}
