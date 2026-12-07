import { BadRequestException, NotFoundException } from '@nestjs/common';
import { StatsChatRole, StatsChatStatus } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import type { AiQuotaService } from '../ai/ai-quota.service';
import type { PublicUser } from '../auth/auth.service';
import { AppException, tooManyRequests } from '../common/api-error';
import type { PrismaService } from '../prisma/prisma.service';
import type {
  AnalyticsDbService,
  ReadOnlyAnalyticsHandle,
} from './analytics-db';
import type {
  StatsChatHistoryTurn,
  StatsChatResponse,
  StatsChatStep,
} from './chat-ai';
import {
  parseStepsJson,
  StatsChatService,
  storedMessagesToHistory,
  summarizeChatTitle,
} from './stats-chat.service';

type StoredMsg = {
  id: string;
  threadId: string;
  position: number;
  role: StatsChatRole;
  content: string;
  model: string | null;
  steps: unknown;
  createdAt: Date;
};

type StoredThread = {
  id: string;
  userId: string;
  title: string;
  status: StatsChatStatus;
  thinkingStartedAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createInMemoryPrisma() {
  const threads = new Map<string, StoredThread>();
  const messages: StoredMsg[] = [];
  let idSeq = 1;
  const nextId = (prefix: string) => `${prefix}-${idSeq++}`;

  const txClient = {
    statsChatThread: {
      findMany: async (args: {
        where: { userId: string; status?: StatsChatStatus };
        orderBy?: { updatedAt?: 'desc' | 'asc' };
        include?: { _count?: { select?: { messages?: boolean } } };
      }) => {
        const list = [...threads.values()]
          .filter(
            (t) =>
              t.userId === args.where.userId &&
              (args.where.status === undefined ||
                t.status === args.where.status),
          )
          .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
        return list.map((t) => ({
          ...t,
          _count: {
            messages: messages.filter((m) => m.threadId === t.id).length,
          },
        }));
      },
      findFirst: async (args: {
        where: { id: string; userId: string };
        include?: {
          messages?: { orderBy?: { position?: 'asc' | 'desc' }; take?: number };
        };
        select?: Record<string, boolean>;
      }) => {
        const found = threads.get(args.where.id);
        if (!found || found.userId !== args.where.userId) return null;
        if (args.select) {
          return { ...found };
        }
        const dir = args.include?.messages?.orderBy?.position ?? 'asc';
        const sorted = messages
          .filter((m) => m.threadId === found.id)
          .sort((a, b) =>
            dir === 'desc' ? b.position - a.position : a.position - b.position,
          );
        const take = args.include?.messages?.take;
        return {
          ...found,
          messages: take !== undefined ? sorted.slice(0, take) : sorted,
        };
      },
      create: async (args: {
        data: {
          userId: string;
          title: string;
          status: StatsChatStatus;
          thinkingStartedAt: Date | null;
          lastError: string | null;
          messages: {
            create: {
              position: number;
              role: StatsChatRole;
              content: string;
              model: string | null;
              steps: unknown;
            }[];
          };
        };
      }) => {
        const now = new Date();
        const thread: StoredThread = {
          id: nextId('thread'),
          userId: args.data.userId,
          title: args.data.title,
          status: args.data.status,
          thinkingStartedAt: args.data.thinkingStartedAt,
          lastError: args.data.lastError,
          createdAt: now,
          updatedAt: now,
        };
        threads.set(thread.id, thread);
        const createdMsgs: StoredMsg[] = args.data.messages.create.map((m) => {
          const row: StoredMsg = {
            id: nextId('msg'),
            threadId: thread.id,
            position: m.position,
            role: m.role,
            content: m.content,
            model: m.model,
            steps: m.steps,
            createdAt: now,
          };
          messages.push(row);
          return row;
        });
        return { ...thread, messages: createdMsgs };
      },
      update: async (args: {
        where: { id: string };
        data: Partial<StoredThread>;
      }) => {
        const thread = threads.get(args.where.id);
        if (!thread) throw new Error('missing thread');
        if (args.data.status !== undefined) thread.status = args.data.status;
        if (args.data.thinkingStartedAt !== undefined) {
          thread.thinkingStartedAt = args.data.thinkingStartedAt;
        }
        if (args.data.lastError !== undefined) {
          thread.lastError = args.data.lastError;
        }
        if (args.data.updatedAt !== undefined) {
          thread.updatedAt = args.data.updatedAt;
        }
        const threadMsgs = messages
          .filter((m) => m.threadId === thread.id)
          .sort((a, b) => a.position - b.position);
        return { ...thread, messages: threadMsgs };
      },
      delete: async (args: { where: { id: string } }) => {
        threads.delete(args.where.id);
        for (let i = messages.length - 1; i >= 0; i--) {
          if (messages[i]!.threadId === args.where.id) {
            messages.splice(i, 1);
          }
        }
        return { id: args.where.id };
      },
    },
    statsChatMessage: {
      findFirst: async (args: { where: { threadId: string } }) => {
        const threadMsgs = messages
          .filter((m) => m.threadId === args.where.threadId)
          .sort((a, b) => b.position - a.position);
        return threadMsgs[0] ? { position: threadMsgs[0].position } : null;
      },
      create: async (args: {
        data: {
          threadId: string;
          position: number;
          role: StatsChatRole;
          content: string;
          model: string | null;
          steps: unknown;
        };
      }) => {
        const duplicate = messages.some(
          (m) =>
            m.threadId === args.data.threadId &&
            m.position === args.data.position,
        );
        if (duplicate) {
          throw new Error('Unique constraint failed on (threadId, position)');
        }
        const row: StoredMsg = {
          id: nextId('msg'),
          threadId: args.data.threadId,
          position: args.data.position,
          role: args.data.role,
          content: args.data.content,
          model: args.data.model,
          steps: args.data.steps,
          createdAt: new Date(),
        };
        messages.push(row);
        return row;
      },
      delete: async (args: { where: { id: string } }) => {
        const idx = messages.findIndex((m) => m.id === args.where.id);
        if (idx >= 0) messages.splice(idx, 1);
        return { id: args.where.id };
      },
    },
  };

  const prismaStub = {
    ...txClient,
    $transaction: async <T>(fn: (tx: typeof txClient) => Promise<T>) =>
      fn(txClient),
  };

  return {
    prisma: prismaStub as unknown as PrismaService,
    threads,
    messages,
  };
}

function createQuotaStub(opts?: { maxConcurrent?: number }) {
  const active = new Map<string, number>();
  const maxConcurrent = opts?.maxConcurrent ?? 1;
  return {
    acquireSlot: async (userId: string) => {
      const cur = active.get(userId) ?? 0;
      if (cur >= maxConcurrent) {
        throw tooManyRequests('Wait for your current response to finish.');
      }
      active.set(userId, cur + 1);
      let done = false;
      return () => {
        if (done) return;
        done = true;
        const n = active.get(userId) ?? 0;
        if (n <= 1) active.delete(userId);
        else active.set(userId, n - 1);
      };
    },
    assertTokenBudgetMidRun: async () => undefined,
    recordUsage: async () => undefined,
  } as unknown as AiQuotaService;
}

const analyticsStub = {
  withHandle: async <T>(fn: (db: ReadOnlyAnalyticsHandle) => Promise<T>) =>
    fn({} as ReadOnlyAnalyticsHandle),
} as unknown as AnalyticsDbService;

const alice: PublicUser = {
  id: 'user-alice',
  username: 'alice',
  firstName: 'Alice',
  lastName: 'Smith',
  email: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

const bob: PublicUser = {
  id: 'user-bob',
  username: 'bob',
  firstName: 'Bob',
  lastName: 'Jones',
  email: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

describe('StatsChatService background thinking, persistence & quotas', () => {
  it('returns immediately in thinking state and saves the reply when the background run finishes', async () => {
    const { prisma } = createInMemoryPrisma();
    const service = new StatsChatService(
      prisma,
      analyticsStub,
      createQuotaStub(),
    );
    const gate = deferred<StatsChatResponse>();

    const step: StatsChatStep = {
      tool: 'run_sql',
      purpose: 'Count burns',
      sql: 'SELECT burns, COUNT(*) FROM player_game_results GROUP BY burns',
      rowCount: 11,
      truncated: false,
      error: null,
    };

    const started = await service.ask(
      { message: 'How many burns ends your chance of winning?' },
      alice,
      () => gate.promise,
    );

    expect(started.status).toBe('thinking');
    expect(started.messages).toHaveLength(1);

    // Second concurrent request from Alice is blocked with 429 until first completes
    await expect(
      service.ask({ message: 'Second simultaneous chat' }, alice),
    ).rejects.toThrow(AppException);

    gate.resolve({
      answer: '6 burns is 0%.',
      model: 'gemini-4-neon',
      steps: [step],
    });
    await service.waitForIdle(started.id);

    const finished = await service.getThread(started.id, alice);
    expect(finished.status).toBe('idle');
    expect(finished.messages).toHaveLength(2);
    expect(finished.messages[1]).toMatchObject({
      position: 1,
      role: 'assistant',
      content: '6 burns is 0%.',
      model: 'gemini-4-neon',
      steps: [step],
    });
  });

  it('cancels an in-flight turn, cleans up unanswered prompt, and ignores late completion', async () => {
    const { prisma } = createInMemoryPrisma();
    const service = new StatsChatService(
      prisma,
      analyticsStub,
      createQuotaStub(),
    );
    const gate = deferred<StatsChatResponse>();
    let aborted = false;

    const t1 = await service.ask(
      { message: 'Will cancel' },
      alice,
      ({ signal }) => {
        signal?.addEventListener('abort', () => {
          aborted = true;
        });
        return gate.promise;
      },
    );

    const cancelled = await service.cancelThread(t1.id, alice);
    expect(aborted).toBe(true);
    expect(cancelled).toEqual({
      deletedThread: true,
      cancelledMessage: 'Will cancel',
      thread: null,
    });

    gate.resolve({ answer: 'Late', model: 'gemini-4-neon', steps: [] });
    await service.waitForIdle(t1.id);
    expect(await service.listThreads(alice)).toEqual([]);
  });

  it('auto-recovers an orphaned THINKING thread and retries without duplicating the user message', async () => {
    const { prisma, threads, messages } = createInMemoryPrisma();
    const service = new StatsChatService(
      prisma,
      analyticsStub,
      createQuotaStub(),
    );
    const now = new Date();
    threads.set('t-orphan', {
      id: 't-orphan',
      userId: alice.id,
      title: 'Interrupted chat',
      status: StatsChatStatus.THINKING,
      thinkingStartedAt: now,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    });
    messages.push({
      id: 'm-0',
      threadId: 't-orphan',
      position: 0,
      role: StatsChatRole.USER,
      content: 'Retry me',
      model: null,
      steps: [],
      createdAt: now,
    });

    const recovered = await service.getThread('t-orphan', alice);
    expect(recovered.status).toBe('failed');
    expect(recovered.lastError).toMatch(/interrupted/i);

    await service.retryThread('t-orphan', alice, async () => ({
      answer: 'Recovered answer',
      model: 'gemini-4-neon',
      steps: [],
    }));
    await service.waitForIdle('t-orphan');

    const done = await service.getThread('t-orphan', alice);
    expect(done.status).toBe('idle');
    expect(done.messages).toHaveLength(2);
    expect(done.messages[1]?.content).toBe('Recovered answer');
  });

  it('sends all 32 DB messages as context and rejects threads past the 60-message cap', async () => {
    const { prisma, threads, messages } = createInMemoryPrisma();
    const service = new StatsChatService(
      prisma,
      analyticsStub,
      createQuotaStub(),
    );
    const now = new Date();
    threads.set('t-long', {
      id: 't-long',
      userId: alice.id,
      title: 'Long chat',
      status: StatsChatStatus.IDLE,
      thinkingStartedAt: null,
      lastError: null,
      createdAt: now,
      updatedAt: now,
    });

    for (let i = 0; i < 32; i++) {
      messages.push({
        id: `m-${i}`,
        threadId: 't-long',
        position: i,
        role: i % 2 === 0 ? StatsChatRole.USER : StatsChatRole.ASSISTANT,
        content: `Turn ${i}`,
        model: i % 2 === 1 ? 'gemini-4-neon' : null,
        steps:
          i % 2 === 1
            ? [
                {
                  tool: 'run_sql',
                  purpose: 'q',
                  sql: `SELECT ${i}`,
                  rowCount: 1,
                  truncated: false,
                  error: null,
                },
              ]
            : [],
        createdAt: now,
      });
    }

    let seenHistory: StatsChatHistoryTurn[] = [];
    await service.ask(
      { threadId: 't-long', message: 'Follow-up #17' },
      alice,
      async (args) => {
        seenHistory = args.history ?? [];
        return { answer: 'Answer #17', model: 'gemini-4-neon', steps: [] };
      },
    );
    await service.waitForIdle('t-long');
    expect(seenHistory).toHaveLength(32);

    // Push past 60 messages and assert clean cap error
    for (let i = 34; i < 60; i++) {
      messages.push({
        id: `m-extra-${i}`,
        threadId: 't-long',
        position: i,
        role: i % 2 === 0 ? StatsChatRole.USER : StatsChatRole.ASSISTANT,
        content: `Extra ${i}`,
        model: null,
        steps: [],
        createdAt: now,
      });
    }
    await expect(
      service.ask({ threadId: 't-long', message: 'Too long' }, alice),
    ).rejects.toThrow(BadRequestException);
  });

  it('denies another user from reading, continuing, cancelling, or deleting a thread', async () => {
    const { prisma } = createInMemoryPrisma();
    const service = new StatsChatService(
      prisma,
      analyticsStub,
      createQuotaStub(),
    );

    const created = await service.ask(
      { message: 'Alice private question' },
      alice,
      async () => ({ answer: 'Private answer', model: 'gemini-4-neon', steps: [] }),
    );
    await service.waitForIdle(created.id);

    await expect(service.getThread(created.id, bob)).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      service.ask({ threadId: created.id, message: 'Hijack' }, bob),
    ).rejects.toThrow(NotFoundException);
    await expect(service.cancelThread(created.id, bob)).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.deleteThread(created.id, bob)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('handles title trimming and strict steps JSON parsing', () => {
    expect(summarizeChatTitle('   hello   world  ')).toBe('hello world');
    expect(summarizeChatTitle('a'.repeat(100)).length).toBe(80);
    expect(parseStepsJson('not-an-array')).toEqual([]);
    expect(
      storedMessagesToHistory([
        {
          id: '1',
          position: 0,
          role: 'user',
          content: 'Q',
          model: null,
          steps: [],
          createdAt: new Date().toISOString(),
        },
      ]),
    ).toEqual([{ role: 'user', content: 'Q' }]);
  });
});
