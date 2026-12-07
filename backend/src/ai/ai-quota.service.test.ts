import { AiFeature } from '@prisma/client';
import { afterEach, describe, expect, it } from 'vitest';
import { AppException } from '../common/api-error';
import type { PrismaService } from '../prisma/prisma.service';
import {
  extractTokenUsage,
  safeAiProviderError,
  scrubSecrets,
} from './ai-provider-error';
import { AiQuotaService } from './ai-quota.service';

type UsageRow = {
  userId: string | null;
  feature: AiFeature;
  model: string;
  isRequestStart: boolean;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  createdAt: Date;
};

function createUsagePrisma() {
  const events: UsageRow[] = [];

  const filterRows = (where: {
    userId?: string;
    feature?: AiFeature;
    isRequestStart?: boolean;
    createdAt?: { gte: Date };
  }) =>
    events.filter((e) => {
      if (where.userId !== undefined && e.userId !== where.userId) return false;
      if (where.feature !== undefined && e.feature !== where.feature) {
        return false;
      }
      if (
        where.isRequestStart !== undefined &&
        e.isRequestStart !== where.isRequestStart
      ) {
        return false;
      }
      if (
        where.createdAt?.gte &&
        e.createdAt.getTime() < where.createdAt.gte.getTime()
      ) {
        return false;
      }
      return true;
    });

  const prismaStub = {
    statsChatThread: {
      count: async () => 0,
    },
    aiUsageEvent: {
      create: async (args: { data: Omit<UsageRow, 'createdAt'> }) => {
        const row: UsageRow = { ...args.data, createdAt: new Date() };
        events.push(row);
        return row;
      },
      count: async (args: { where: Parameters<typeof filterRows>[0] }) =>
        filterRows(args.where).length,
      findMany: async (args: {
        where: Parameters<typeof filterRows>[0];
        orderBy?: { createdAt?: 'desc' | 'asc' };
        take?: number;
      }) => {
        const sorted = filterRows(args.where).sort(
          (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
        );
        return args.take !== undefined ? sorted.slice(0, args.take) : sorted;
      },
      aggregate: async (args: { where: Parameters<typeof filterRows>[0] }) => {
        const sum = filterRows(args.where).reduce(
          (acc, e) => acc + e.totalTokens,
          0,
        );
        return { _sum: { totalTokens: sum } };
      },
    },
  };

  return {
    prisma: prismaStub as unknown as PrismaService,
    events,
  };
}

describe('AiQuotaService', () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    for (const k of Object.keys(process.env)) {
      if (k.startsWith('AI_')) delete process.env[k];
    }
    Object.assign(process.env, savedEnv);
  });

  it('blocks concurrent requests for the same user until released', async () => {
    const { prisma } = createUsagePrisma();
    const quota = new AiQuotaService(prisma);

    const release = await quota.acquireSlot('u1', AiFeature.STATS_CHAT);
    await expect(
      quota.acquireSlot('u1', AiFeature.STATS_CHAT),
    ).rejects.toThrow(AppException);

    const release2 = await quota.acquireSlot('u2', AiFeature.STATS_CHAT);
    release2();

    release();
    const releaseAgain = await quota.acquireSlot('u1', AiFeature.STATS_CHAT);
    releaseAgain();
  });

  it('returns resetAt without exposing token counts when daily token limit is hit', async () => {
    process.env.AI_USER_DAILY_TOKEN_LIMIT = '1000';
    const { prisma } = createUsagePrisma();
    const quota = new AiQuotaService(prisma);

    const release = await quota.acquireSlot('u1', AiFeature.STATS_CHAT);
    await quota.recordUsage({
      userId: 'u1',
      feature: AiFeature.STATS_CHAT,
      model: 'gemini-4-neon',
      isRequestStart: true,
      usage: { promptTokens: 400, completionTokens: 200, totalTokens: 600 },
    });
    await quota.assertTokenBudgetMidRun('u1');

    await quota.recordUsage({
      userId: 'u1',
      feature: AiFeature.STATS_CHAT,
      model: 'gemini-4-neon',
      isRequestStart: false,
      usage: { promptTokens: 300, completionTokens: 200, totalTokens: 500 },
    });

    let caught: unknown;
    try {
      await quota.assertTokenBudgetMidRun('u1');
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(AppException);
    const err = caught as AppException;
    expect(err.getStatus()).toBe(429);
    expect(err.message).toMatch(/reached your chat limit/i);
    expect(err.message).not.toMatch(/1,000|1000|tokens/i);
    expect(err.details?.[0]).toMatch(/^resetAt:\d{4}-\d{2}-\d{2}T/);
    release();
  });

  it('enforces the global daily circuit breaker across separate accounts', async () => {
    process.env.AI_GLOBAL_DAILY_TOKEN_LIMIT = '500';
    const { prisma } = createUsagePrisma();
    const quota = new AiQuotaService(prisma);

    await quota.recordUsage({
      userId: 'u-sybil-1',
      feature: AiFeature.STATS_CHAT,
      model: 'gemini-4-neon',
      isRequestStart: true,
      usage: { promptTokens: 300, completionTokens: 250, totalTokens: 550 },
    });

    let caught: unknown;
    try {
      await quota.acquireSlot('u-sybil-2', AiFeature.STATS_CHAT);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(AppException);
    const err = caught as AppException;
    expect(err.getStatus()).toBe(429);
    expect(err.details?.[0]).toMatch(/^resetAt:/);
  });

  it('counts multi-step tool calls as 1 user question toward the daily request cap', async () => {
    process.env.AI_USER_DAILY_CHAT_LIMIT = '2';
    const { prisma } = createUsagePrisma();
    const quota = new AiQuotaService(prisma);

    for (let i = 0; i < 3; i++) {
      await quota.recordUsage({
        userId: 'u1',
        feature: AiFeature.STATS_CHAT,
        model: 'gemini-4-neon',
        isRequestStart: i === 0,
        usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
      });
    }
    await quota.recordUsage({
      userId: 'u1',
      feature: AiFeature.STATS_CHAT,
      model: 'gemini-4-neon',
      isRequestStart: true,
      usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
    });

    await expect(
      quota.acquireSlot('u1', AiFeature.STATS_CHAT),
    ).rejects.toThrow(/reached your chat limit/i);
  });
});

describe('ai-provider-error & extractTokenUsage', () => {
  it('scrubs API keys and returns safe user-facing messages', () => {
    expect(scrubSecrets('bad key AIzaSySecret1234567890')).toBe(
      'bad key [redacted-key]',
    );
    expect(safeAiProviderError('Gemini', 429, 'quota exceeded')).toMatch(
      /rate-limited/i,
    );
    expect(
      safeAiProviderError('Gemini', 403, 'API key AIzaSySecret1234567890 invalid'),
    ).not.toContain('AIza');
  });

  it('reads reported usage and falls back to character estimate when omitted', () => {
    expect(
      extractTokenUsage(
        { usage: { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 } },
        400,
        100,
      ),
    ).toEqual({ promptTokens: 120, completionTokens: 45, totalTokens: 165 });

    const est = extractTokenUsage({}, 400, 100);
    expect(est.totalTokens).toBeGreaterThan(0);
  });
});
