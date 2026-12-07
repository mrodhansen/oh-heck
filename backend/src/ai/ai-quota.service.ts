import { Injectable } from '@nestjs/common';
import { AiFeature, StatsChatStatus } from '@prisma/client';
import { tooManyRequests } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import type { TokenUsage } from './ai-provider-error';

const TEN_MINUTES_MS = 10 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export type AiQuotaLimits = {
  maxConcurrentPerUser: number;
  userBurstLimit: number;
  userDailyChatLimit: number;
  userDailyVisionLimit: number;
  userDailyTokenLimit: number;
  globalDailyRequestLimit: number;
  globalDailyTokenLimit: number;
};

function positiveIntEnv(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: number,
): number {
  const raw = env[key]?.trim();
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

export function resolveAiQuotaLimits(
  env: NodeJS.ProcessEnv = process.env,
): AiQuotaLimits {
  return {
    maxConcurrentPerUser: positiveIntEnv(env, 'AI_MAX_CONCURRENT_PER_USER', 1),
    userBurstLimit: positiveIntEnv(env, 'AI_USER_BURST_LIMIT', 8),
    userDailyChatLimit: positiveIntEnv(env, 'AI_USER_DAILY_CHAT_LIMIT', 30),
    userDailyVisionLimit: positiveIntEnv(env, 'AI_USER_DAILY_VISION_LIMIT', 15),
    userDailyTokenLimit: positiveIntEnv(
      env,
      'AI_USER_DAILY_TOKEN_LIMIT',
      150_000,
    ),
    globalDailyRequestLimit: positiveIntEnv(
      env,
      'AI_GLOBAL_DAILY_REQUEST_LIMIT',
      200,
    ),
    globalDailyTokenLimit: positiveIntEnv(
      env,
      'AI_GLOBAL_DAILY_TOKEN_LIMIT',
      750_000,
    ),
  };
}

export function formatWaitDuration(resetAt: Date, nowMs = Date.now()): string {
  const diffMs = Math.max(60_000, resetAt.getTime() - nowMs);
  const totalMinutes = Math.ceil(diffMs / 60_000);
  if (totalMinutes < 60) {
    return `in ${totalMinutes} minute${totalMinutes === 1 ? '' : 's'}`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (mins === 0) {
    return `in ${hours} hour${hours === 1 ? '' : 's'}`;
  }
  return `in ${hours} hour${hours === 1 ? '' : 's'} ${mins} minute${mins === 1 ? '' : 's'}`;
}

function limitReachedException(
  feature: AiFeature,
  resetAt: Date,
  nowMs: number,
) {
  const waitText = formatWaitDuration(resetAt, nowMs);
  const msg =
    feature === AiFeature.SCORECARD_VISION
      ? `You've reached the scorecard scan limit. You can scan again ${waitText}.`
      : `You've reached your chat limit. You can use the chat again ${waitText}.`;
  return tooManyRequests(msg, [`resetAt:${resetAt.toISOString()}`]);
}

@Injectable()
export class AiQuotaService {
  private readonly activeByUser = new Map<string, number>();

  constructor(private readonly prisma: PrismaService) {}

  getLimits(): AiQuotaLimits {
    return resolveAiQuotaLimits();
  }

  private computeCountResetAt(
    eventsDesc: { createdAt: Date }[],
    limit: number,
    windowMs: number,
    nowMs: number,
  ): Date {
    const idx = Math.min(limit - 1, eventsDesc.length - 1);
    const pivot = idx >= 0 ? eventsDesc[idx]!.createdAt.getTime() : nowMs;
    return new Date(Math.max(nowMs + 60_000, pivot + windowMs));
  }

  private computeTokenResetAt(
    eventsDesc: { totalTokens: number; createdAt: Date }[],
    tokenLimit: number,
    windowMs: number,
    nowMs: number,
  ): Date {
    let running = 0;
    let pivotMs = nowMs;
    for (const e of eventsDesc) {
      running += e.totalTokens;
      pivotMs = e.createdAt.getTime();
      if (running >= tokenLimit) break;
    }
    return new Date(Math.max(nowMs + 60_000, pivotMs + windowMs));
  }

  private async findResetForRequestLimit(args: {
    userId?: string;
    feature?: AiFeature;
    limit: number;
    windowMs: number;
    nowMs: number;
  }): Promise<Date> {
    const since = new Date(args.nowMs - args.windowMs);
    const rows = await this.prisma.aiUsageEvent.findMany({
      where: {
        ...(args.userId !== undefined ? { userId: args.userId } : {}),
        ...(args.feature !== undefined ? { feature: args.feature } : {}),
        isRequestStart: true,
        createdAt: { gte: since },
      },
      orderBy: { createdAt: 'desc' },
      take: args.limit,
      select: { createdAt: true },
    });
    return this.computeCountResetAt(rows, args.limit, args.windowMs, args.nowMs);
  }

  private async findResetForTokenLimit(args: {
    userId?: string;
    tokenLimit: number;
    windowMs: number;
    nowMs: number;
  }): Promise<Date> {
    const since = new Date(args.nowMs - args.windowMs);
    const rows = await this.prisma.aiUsageEvent.findMany({
      where: {
        ...(args.userId !== undefined ? { userId: args.userId } : {}),
        createdAt: { gte: since },
      },
      orderBy: { createdAt: 'desc' },
      select: { totalTokens: true, createdAt: true },
    });
    return this.computeTokenResetAt(
      rows,
      args.tokenLimit,
      args.windowMs,
      args.nowMs,
    );
  }

  /**
   * Checks per-user concurrency, rolling 10-minute burst, rolling 24-hour
   * per-user request & token quotas, and the rolling 24-hour global app-wide
   * circuit breaker. Never exposes usage numbers; includes exact resetAt.
   */
  async acquireSlot(
    userId: string,
    feature: AiFeature,
  ): Promise<() => void> {
    const limits = this.getLimits();
    const active = this.activeByUser.get(userId) ?? 0;
    if (active >= limits.maxConcurrentPerUser) {
      throw tooManyRequests(
        'Please wait for your current response to finish (or click Stop) before sending another.',
      );
    }

    if (feature === AiFeature.STATS_CHAT) {
      const thinkingCount = await this.prisma.statsChatThread.count({
        where: { userId, status: StatsChatStatus.THINKING },
      });
      if (thinkingCount >= limits.maxConcurrentPerUser) {
        throw tooManyRequests(
          'Please wait for your current response to finish (or click Stop) before sending another.',
        );
      }
    }

    const nowMs = Date.now();
    const tenMinAgo = new Date(nowMs - TEN_MINUTES_MS);
    const dayAgo = new Date(nowMs - TWENTY_FOUR_HOURS_MS);

    const [
      userBurstCount,
      userFeatureDailyCount,
      userDailyTokenAgg,
      globalDailyRequestCount,
      globalDailyTokenAgg,
    ] = await Promise.all([
      this.prisma.aiUsageEvent.count({
        where: {
          userId,
          isRequestStart: true,
          createdAt: { gte: tenMinAgo },
        },
      }),
      this.prisma.aiUsageEvent.count({
        where: {
          userId,
          feature,
          isRequestStart: true,
          createdAt: { gte: dayAgo },
        },
      }),
      this.prisma.aiUsageEvent.aggregate({
        where: { userId, createdAt: { gte: dayAgo } },
        _sum: { totalTokens: true },
      }),
      this.prisma.aiUsageEvent.count({
        where: { isRequestStart: true, createdAt: { gte: dayAgo } },
      }),
      this.prisma.aiUsageEvent.aggregate({
        where: { createdAt: { gte: dayAgo } },
        _sum: { totalTokens: true },
      }),
    ]);

    const userDailyTokens = userDailyTokenAgg._sum.totalTokens ?? 0;
    const globalDailyTokens = globalDailyTokenAgg._sum.totalTokens ?? 0;

    if (userBurstCount >= limits.userBurstLimit) {
      const resetAt = await this.findResetForRequestLimit({
        userId,
        limit: limits.userBurstLimit,
        windowMs: TEN_MINUTES_MS,
        nowMs,
      });
      throw limitReachedException(feature, resetAt, nowMs);
    }

    const featureLimit =
      feature === AiFeature.STATS_CHAT
        ? limits.userDailyChatLimit
        : limits.userDailyVisionLimit;
    if (userFeatureDailyCount >= featureLimit) {
      const resetAt = await this.findResetForRequestLimit({
        userId,
        feature,
        limit: featureLimit,
        windowMs: TWENTY_FOUR_HOURS_MS,
        nowMs,
      });
      throw limitReachedException(feature, resetAt, nowMs);
    }

    if (userDailyTokens >= limits.userDailyTokenLimit) {
      const resetAt = await this.findResetForTokenLimit({
        userId,
        tokenLimit: limits.userDailyTokenLimit,
        windowMs: TWENTY_FOUR_HOURS_MS,
        nowMs,
      });
      throw limitReachedException(feature, resetAt, nowMs);
    }

    if (globalDailyRequestCount >= limits.globalDailyRequestLimit) {
      const resetAt = await this.findResetForRequestLimit({
        limit: limits.globalDailyRequestLimit,
        windowMs: TWENTY_FOUR_HOURS_MS,
        nowMs,
      });
      throw limitReachedException(feature, resetAt, nowMs);
    }

    if (globalDailyTokens >= limits.globalDailyTokenLimit) {
      const resetAt = await this.findResetForTokenLimit({
        tokenLimit: limits.globalDailyTokenLimit,
        windowMs: TWENTY_FOUR_HOURS_MS,
        nowMs,
      });
      throw limitReachedException(feature, resetAt, nowMs);
    }

    const activeAfter = this.activeByUser.get(userId) ?? 0;
    if (activeAfter >= limits.maxConcurrentPerUser) {
      throw tooManyRequests(
        'Please wait for your current response to finish (or click Stop) before sending another.',
      );
    }
    this.activeByUser.set(userId, activeAfter + 1);

    let released = false;
    return () => {
      if (released) return;
      released = true;
      const cur = this.activeByUser.get(userId) ?? 0;
      if (cur <= 1) {
        this.activeByUser.delete(userId);
      } else {
        this.activeByUser.set(userId, cur - 1);
      }
    };
  }

  /**
   * Re-checks per-user and global 24-hour token budgets before follow-up tool
   * iterations so a runaway loop is stopped immediately once a cap is crossed.
   */
  async assertTokenBudgetMidRun(userId: string): Promise<void> {
    const limits = this.getLimits();
    const nowMs = Date.now();
    const dayAgo = new Date(nowMs - TWENTY_FOUR_HOURS_MS);
    const [userAgg, globalAgg] = await Promise.all([
      this.prisma.aiUsageEvent.aggregate({
        where: { userId, createdAt: { gte: dayAgo } },
        _sum: { totalTokens: true },
      }),
      this.prisma.aiUsageEvent.aggregate({
        where: { createdAt: { gte: dayAgo } },
        _sum: { totalTokens: true },
      }),
    ]);

    const userTokens = userAgg._sum.totalTokens ?? 0;
    const globalTokens = globalAgg._sum.totalTokens ?? 0;
    if (userTokens >= limits.userDailyTokenLimit) {
      const resetAt = await this.findResetForTokenLimit({
        userId,
        tokenLimit: limits.userDailyTokenLimit,
        windowMs: TWENTY_FOUR_HOURS_MS,
        nowMs,
      });
      throw limitReachedException(AiFeature.STATS_CHAT, resetAt, nowMs);
    }
    if (globalTokens >= limits.globalDailyTokenLimit) {
      const resetAt = await this.findResetForTokenLimit({
        tokenLimit: limits.globalDailyTokenLimit,
        windowMs: TWENTY_FOUR_HOURS_MS,
        nowMs,
      });
      throw limitReachedException(AiFeature.STATS_CHAT, resetAt, nowMs);
    }
  }

  async recordUsage(args: {
    userId: string;
    feature: AiFeature;
    model: string;
    isRequestStart: boolean;
    usage: TokenUsage;
  }): Promise<void> {
    await this.prisma.aiUsageEvent.create({
      data: {
        userId: args.userId,
        feature: args.feature,
        model: args.model,
        isRequestStart: args.isRequestStart,
        promptTokens: Math.max(0, Math.floor(args.usage.promptTokens)),
        completionTokens: Math.max(0, Math.floor(args.usage.completionTokens)),
        totalTokens: Math.max(0, Math.floor(args.usage.totalTokens)),
      },
    });
  }
}
