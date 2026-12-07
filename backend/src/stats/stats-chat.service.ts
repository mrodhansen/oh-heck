import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common';
import {
  AiFeature,
  Prisma,
  StatsChatRole,
  StatsChatStatus,
} from '@prisma/client';
import { AiQuotaService } from '../ai/ai-quota.service';
import type { PublicUser } from '../auth/auth.service';
import { AppException } from '../common/api-error';
import { toInputJson, type JsonObject } from '../common/json';
import { PrismaService } from '../prisma/prisma.service';
import {
  AnalyticsDbService,
  type ReadOnlyAnalyticsHandle,
} from './analytics-db';
import {
  isRateLimitException,
  runStatsChatAgent,
  type ChatUsageCallback,
  type StatsChatHistoryTurn,
  type StatsChatResponse,
  type StatsChatStep,
  type StatsChatViewer,
} from './chat-ai';
import type { StatsChatDto } from './dto';

const MAX_TITLE_CHARS = 80;
const MAX_MESSAGES_PER_THREAD = 60;
const MAX_THREAD_HISTORY_CHARS = 120_000;
const STALE_THINKING_MS = 3 * 60 * 1000;
const INTERRUPTED_ERROR =
  'Response was interrupted before finishing. Click Retry to run it again.';

export type StatsChatThreadStatus = 'idle' | 'thinking' | 'failed';

export type StatsChatSummaryDto = {
  id: string;
  title: string;
  status: StatsChatThreadStatus;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
};

export type StatsChatMessageDto = {
  id: string;
  position: number;
  role: 'user' | 'assistant';
  content: string;
  model: string | null;
  steps: StatsChatStep[];
  createdAt: string;
};

export type StatsChatThreadDetailDto = {
  id: string;
  title: string;
  status: StatsChatThreadStatus;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  messages: StatsChatMessageDto[];
};

export type StatsChatCancelResponseDto = {
  deletedThread: boolean;
  cancelledMessage: string | null;
  thread: StatsChatThreadDetailDto | null;
};

type ChatAgentRunner = (args: {
  message: string;
  history?: StatsChatHistoryTurn[];
  viewer: StatsChatViewer;
  db: ReadOnlyAnalyticsHandle;
  signal?: AbortSignal;
  onUsage?: ChatUsageCallback;
  checkBudget?: () => Promise<void>;
}) => Promise<StatsChatResponse>;

type InFlightJob = {
  controller: AbortController;
  userMessageId: string;
  promise: Promise<void>;
};

export function summarizeChatTitle(firstMessage: string): string {
  const collapsed = firstMessage.replace(/\s+/g, ' ').trim();
  if (!collapsed) return 'Stats Chat';
  if (collapsed.length <= MAX_TITLE_CHARS) return collapsed;
  return `${collapsed.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapStatus(status: StatsChatStatus): StatsChatThreadStatus {
  if (status === StatsChatStatus.THINKING) return 'thinking';
  if (status === StatsChatStatus.FAILED) return 'failed';
  return 'idle';
}

export function parseStepsJson(raw: unknown): StatsChatStep[] {
  if (!Array.isArray(raw)) return [];
  const out: StatsChatStep[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const tool = item.tool;
    if (
      tool !== 'run_sql' &&
      tool !== 'get_schema' &&
      tool !== 'get_player_directory'
    ) {
      continue;
    }
    out.push({
      tool,
      purpose: typeof item.purpose === 'string' ? item.purpose : null,
      sql: typeof item.sql === 'string' ? item.sql : null,
      rowCount: typeof item.rowCount === 'number' ? item.rowCount : null,
      truncated: item.truncated === true,
      error: typeof item.error === 'string' ? item.error : null,
    });
  }
  return out;
}

function stepsToJson(steps: StatsChatStep[]): Prisma.InputJsonValue {
  const objects: JsonObject[] = steps.map((s) => ({
    tool: s.tool,
    purpose: s.purpose,
    sql: s.sql,
    rowCount: s.rowCount,
    truncated: s.truncated,
    error: s.error,
  }));
  return toInputJson(objects);
}

function extractSqlQueries(steps: StatsChatStep[]): string[] {
  return steps
    .filter((s) => s.tool === 'run_sql' && s.error === null && s.sql)
    .map((s) => s.sql!);
}

export function storedMessagesToHistory(
  messages: StatsChatMessageDto[],
): StatsChatHistoryTurn[] {
  return messages.map((m) => {
    if (m.role === 'assistant') {
      const sqlQueries = extractSqlQueries(m.steps);
      if (sqlQueries.length > 0) {
        return { role: 'assistant', content: m.content, sqlQueries };
      }
    }
    return { role: m.role, content: m.content };
  });
}

function totalHistoryChars(history: StatsChatHistoryTurn[]): number {
  let chars = 0;
  for (const h of history) {
    chars += h.content.length;
    if (h.sqlQueries) {
      for (const q of h.sqlQueries) chars += q.length;
    }
  }
  return chars;
}

function formatStoredError(err: unknown): string {
  if (isRateLimitException(err)) {
    const resetDetail = err.details?.find((d) => d.startsWith('resetAt:'));
    if (resetDetail) {
      return `[${resetDetail}] ${err.message}`;
    }
    return err.message;
  }
  if (err instanceof AppException) {
    return err.message;
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return 'Could not answer that stats question';
}

type ThreadRowBase = {
  id: string;
  title: string;
  status: StatsChatStatus;
  thinkingStartedAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type ThreadWithMessages = ThreadRowBase & {
  messages: {
    id: string;
    position: number;
    role: StatsChatRole;
    content: string;
    model: string | null;
    steps: unknown;
    createdAt: Date;
  }[];
};

function toThreadDetailDto(thread: ThreadWithMessages): StatsChatThreadDetailDto {
  return {
    id: thread.id,
    title: thread.title,
    status: mapStatus(thread.status),
    lastError: thread.lastError,
    createdAt: thread.createdAt.toISOString(),
    updatedAt: thread.updatedAt.toISOString(),
    messages: thread.messages.map((m) => ({
      id: m.id,
      position: m.position,
      role: m.role === StatsChatRole.USER ? 'user' : 'assistant',
      content: m.content,
      model: m.model,
      steps: parseStepsJson(m.steps),
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

@Injectable()
export class StatsChatService implements OnModuleDestroy {
  private readonly inFlightByThreadId = new Map<string, InFlightJob>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly analyticsDb: AnalyticsDbService,
    private readonly aiQuota: AiQuotaService,
  ) {}

  onModuleDestroy(): void {
    for (const job of this.inFlightByThreadId.values()) {
      job.controller.abort();
    }
    this.inFlightByThreadId.clear();
  }

  /** Test/coordination helper to await an active background turn. */
  async waitForIdle(threadId: string): Promise<void> {
    const job = this.inFlightByThreadId.get(threadId);
    if (job) {
      await job.promise;
    }
  }

  private isStaleThinking(thread: {
    id: string;
    status: StatsChatStatus;
    thinkingStartedAt: Date | null;
  }): boolean {
    if (thread.status !== StatsChatStatus.THINKING) return false;
    if (!this.inFlightByThreadId.has(thread.id)) return true;
    if (!thread.thinkingStartedAt) return false;
    return Date.now() - thread.thinkingStartedAt.getTime() > STALE_THINKING_MS;
  }

  private async reconcileStaleThread(thread: {
    id: string;
    status: StatsChatStatus;
    thinkingStartedAt: Date | null;
  }): Promise<boolean> {
    if (!this.isStaleThinking(thread)) return false;
    const staleJob = this.inFlightByThreadId.get(thread.id);
    if (staleJob) {
      staleJob.controller.abort();
      this.inFlightByThreadId.delete(thread.id);
    }
    await this.prisma.statsChatThread.update({
      where: { id: thread.id },
      data: {
        status: StatsChatStatus.FAILED,
        thinkingStartedAt: null,
        lastError: INTERRUPTED_ERROR,
      },
    });
    return true;
  }

  async listThreads(user: PublicUser): Promise<StatsChatSummaryDto[]> {
    const rows = await this.prisma.statsChatThread.findMany({
      where: { userId: user.id },
      orderBy: { updatedAt: 'desc' },
      include: {
        _count: { select: { messages: true } },
      },
    });

    const out: StatsChatSummaryDto[] = [];
    for (const r of rows) {
      const reconciled = await this.reconcileStaleThread(r);
      out.push({
        id: r.id,
        title: r.title,
        status: reconciled ? 'failed' : mapStatus(r.status),
        lastError: reconciled ? INTERRUPTED_ERROR : r.lastError,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        messageCount: r._count.messages,
      });
    }
    return out;
  }

  async getThread(
    threadId: string,
    user: PublicUser,
  ): Promise<StatsChatThreadDetailDto> {
    const thread = await this.prisma.statsChatThread.findFirst({
      where: { id: threadId, userId: user.id },
      include: {
        messages: { orderBy: { position: 'asc' } },
      },
    });
    if (!thread) {
      throw new NotFoundException('Chat not found');
    }
    const reconciled = await this.reconcileStaleThread(thread);
    if (reconciled) {
      return toThreadDetailDto({
        ...thread,
        status: StatsChatStatus.FAILED,
        thinkingStartedAt: null,
        lastError: INTERRUPTED_ERROR,
      });
    }
    return toThreadDetailDto(thread);
  }

  async deleteThread(
    threadId: string,
    user: PublicUser,
  ): Promise<{ ok: true }> {
    const existing = await this.prisma.statsChatThread.findFirst({
      where: { id: threadId, userId: user.id },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Chat not found');
    }
    const job = this.inFlightByThreadId.get(existing.id);
    if (job) {
      job.controller.abort();
      this.inFlightByThreadId.delete(existing.id);
    }
    await this.prisma.statsChatThread.delete({ where: { id: existing.id } });
    return { ok: true };
  }

  async ask(
    dto: StatsChatDto,
    user: PublicUser,
    agentRunner: ChatAgentRunner = runStatsChatAgent,
  ): Promise<StatsChatThreadDetailDto> {
    const message = dto.message.trim();
    if (!message) {
      throw new BadRequestException('Message cannot be empty');
    }

    // Reconcile any orphaned thinking thread for this user before quota check
    const userThinking = await this.prisma.statsChatThread.findMany({
      where: { userId: user.id, status: StatsChatStatus.THINKING },
      select: { id: true, status: true, thinkingStartedAt: true },
    });
    for (const t of userThinking) {
      await this.reconcileStaleThread(t);
    }

    if (dto.threadId) {
      const check = await this.prisma.statsChatThread.findFirst({
        where: { id: dto.threadId, userId: user.id },
        select: { id: true },
      });
      if (!check) {
        throw new NotFoundException('Chat not found');
      }
    }

    const releaseSlot = await this.aiQuota.acquireSlot(
      user.id,
      AiFeature.STATS_CHAT,
    );

    let savedThread: ThreadWithMessages;
    try {
      const now = new Date();
      savedThread = await this.prisma.$transaction(async (tx) => {
        if (dto.threadId) {
          const owned = await tx.statsChatThread.findFirst({
            where: { id: dto.threadId, userId: user.id },
            include: { messages: { orderBy: { position: 'asc' } } },
          });
          if (!owned) {
            throw new NotFoundException('Chat not found');
          }
          if (owned.status === StatsChatStatus.THINKING) {
            throw new ConflictException(
              'This chat is already thinking on a response',
            );
          }

          const msgs = owned.messages;
          const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1]! : null;
          const dropFailedUser =
            owned.status === StatsChatStatus.FAILED &&
            lastMsg?.role === StatsChatRole.USER;
          const effectivePriorCount = dropFailedUser
            ? msgs.length - 1
            : msgs.length;

          if (effectivePriorCount >= MAX_MESSAGES_PER_THREAD) {
            throw new BadRequestException(
              'This chat has reached the maximum length. Start a new chat to continue.',
            );
          }

          const effectivePriorDtos = toThreadDetailDto(owned).messages.slice(
            0,
            effectivePriorCount,
          );
          if (
            totalHistoryChars(storedMessagesToHistory(effectivePriorDtos)) >
            MAX_THREAD_HISTORY_CHARS
          ) {
            throw new BadRequestException(
              'This chat has grown too long. Start a new chat to continue.',
            );
          }

          if (dropFailedUser && lastMsg) {
            await tx.statsChatMessage.delete({ where: { id: lastMsg.id } });
          }

          const latest = await tx.statsChatMessage.findFirst({
            where: { threadId: owned.id },
            orderBy: { position: 'desc' },
            select: { position: true },
          });
          const nextPos = (latest?.position ?? -1) + 1;

          await tx.statsChatMessage.create({
            data: {
              threadId: owned.id,
              position: nextPos,
              role: StatsChatRole.USER,
              content: message,
              model: null,
              steps: toInputJson([]),
            },
          });

          return tx.statsChatThread.update({
            where: { id: owned.id },
            data: {
              status: StatsChatStatus.THINKING,
              thinkingStartedAt: now,
              lastError: null,
              updatedAt: now,
            },
            include: { messages: { orderBy: { position: 'asc' } } },
          });
        }

        return tx.statsChatThread.create({
          data: {
            userId: user.id,
            title: summarizeChatTitle(message),
            status: StatsChatStatus.THINKING,
            thinkingStartedAt: now,
            lastError: null,
            messages: {
              create: [
                {
                  position: 0,
                  role: StatsChatRole.USER,
                  content: message,
                  model: null,
                  steps: toInputJson([]),
                },
              ],
            },
          },
          include: { messages: { orderBy: { position: 'asc' } } },
        });
      });
    } catch (err) {
      releaseSlot();
      throw err;
    }

    const detail = toThreadDetailDto(savedThread);
    const latestUserMsg = detail.messages[detail.messages.length - 1]!;
    const priorMessages = detail.messages.slice(0, -1);

    this.spawnAgentTurn({
      threadId: detail.id,
      userMessageId: latestUserMsg.id,
      userMessagePosition: latestUserMsg.position,
      prompt: message,
      history: storedMessagesToHistory(priorMessages),
      user,
      agentRunner,
      releaseSlot,
    });

    return detail;
  }

  async retryThread(
    threadId: string,
    user: PublicUser,
    agentRunner: ChatAgentRunner = runStatsChatAgent,
  ): Promise<StatsChatThreadDetailDto> {
    const check = await this.prisma.statsChatThread.findFirst({
      where: { id: threadId, userId: user.id },
      select: { id: true, status: true, thinkingStartedAt: true },
    });
    if (!check) {
      throw new NotFoundException('Chat not found');
    }
    await this.reconcileStaleThread(check);

    const releaseSlot = await this.aiQuota.acquireSlot(
      user.id,
      AiFeature.STATS_CHAT,
    );

    let updatedThread: ThreadWithMessages;
    try {
      const now = new Date();
      updatedThread = await this.prisma.$transaction(async (tx) => {
        const owned = await tx.statsChatThread.findFirst({
          where: { id: threadId, userId: user.id },
          include: { messages: { orderBy: { position: 'asc' } } },
        });
        if (!owned) {
          throw new NotFoundException('Chat not found');
        }
        if (owned.status === StatsChatStatus.THINKING) {
          throw new ConflictException(
            'This chat is already thinking on a response',
          );
        }
        const lastMsg =
          owned.messages.length > 0
            ? owned.messages[owned.messages.length - 1]!
            : null;
        if (
          owned.status !== StatsChatStatus.FAILED ||
          !lastMsg ||
          lastMsg.role !== StatsChatRole.USER
        ) {
          throw new BadRequestException('Nothing to retry on this chat');
        }

        return tx.statsChatThread.update({
          where: { id: owned.id },
          data: {
            status: StatsChatStatus.THINKING,
            thinkingStartedAt: now,
            lastError: null,
            updatedAt: now,
          },
          include: { messages: { orderBy: { position: 'asc' } } },
        });
      });
    } catch (err) {
      releaseSlot();
      throw err;
    }

    const detail = toThreadDetailDto(updatedThread);
    const latestUserMsg = detail.messages[detail.messages.length - 1]!;
    const priorMessages = detail.messages.slice(0, -1);

    this.spawnAgentTurn({
      threadId: detail.id,
      userMessageId: latestUserMsg.id,
      userMessagePosition: latestUserMsg.position,
      prompt: latestUserMsg.content,
      history: storedMessagesToHistory(priorMessages),
      user,
      agentRunner,
      releaseSlot,
    });

    return detail;
  }

  async cancelThread(
    threadId: string,
    user: PublicUser,
  ): Promise<StatsChatCancelResponseDto> {
    const existing = await this.prisma.statsChatThread.findFirst({
      where: { id: threadId, userId: user.id },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('Chat not found');
    }

    const job = this.inFlightByThreadId.get(threadId);
    if (job) {
      job.controller.abort();
      this.inFlightByThreadId.delete(threadId);
    }

    return this.prisma.$transaction(async (tx) => {
      const owned = await tx.statsChatThread.findFirst({
        where: { id: threadId, userId: user.id },
        include: { messages: { orderBy: { position: 'asc' } } },
      });
      if (!owned) {
        throw new NotFoundException('Chat not found');
      }

      const lastMsg =
        owned.messages.length > 0
          ? owned.messages[owned.messages.length - 1]!
          : null;
      const canPop =
        (owned.status === StatsChatStatus.THINKING ||
          owned.status === StatsChatStatus.FAILED) &&
        lastMsg?.role === StatsChatRole.USER;

      if (!canPop || !lastMsg) {
        return {
          deletedThread: false,
          cancelledMessage: null,
          thread: toThreadDetailDto(owned),
        };
      }

      if (owned.messages.length === 1) {
        await tx.statsChatThread.delete({ where: { id: owned.id } });
        return {
          deletedThread: true,
          cancelledMessage: lastMsg.content,
          thread: null,
        };
      }

      await tx.statsChatMessage.delete({ where: { id: lastMsg.id } });
      const updated = await tx.statsChatThread.update({
        where: { id: owned.id },
        data: {
          status: StatsChatStatus.IDLE,
          thinkingStartedAt: null,
          lastError: null,
        },
        include: { messages: { orderBy: { position: 'asc' } } },
      });
      return {
        deletedThread: false,
        cancelledMessage: lastMsg.content,
        thread: toThreadDetailDto(updated),
      };
    });
  }

  private spawnAgentTurn(args: {
    threadId: string;
    userMessageId: string;
    userMessagePosition: number;
    prompt: string;
    history: StatsChatHistoryTurn[];
    user: PublicUser;
    agentRunner: ChatAgentRunner;
    releaseSlot: () => void;
  }): void {
    const controller = new AbortController();

    const promise = (async () => {
      try {
        const agentRes = await this.analyticsDb.withHandle((db) =>
          args.agentRunner({
            message: args.prompt,
            history: args.history,
            viewer: {
              id: args.user.id,
              firstName: args.user.firstName,
              lastName: args.user.lastName,
            },
            db,
            signal: controller.signal,
            onUsage: async ({ model, isRequestStart, usage }) => {
              await this.aiQuota.recordUsage({
                userId: args.user.id,
                feature: AiFeature.STATS_CHAT,
                model,
                isRequestStart,
                usage,
              });
            },
            checkBudget: () =>
              this.aiQuota.assertTokenBudgetMidRun(args.user.id),
          }),
        );

        if (controller.signal.aborted) return;

        await this.prisma.$transaction(async (tx) => {
          const current = await tx.statsChatThread.findFirst({
            where: { id: args.threadId, userId: args.user.id },
            include: {
              messages: { orderBy: { position: 'desc' }, take: 1 },
            },
          });
          if (
            !current ||
            current.status !== StatsChatStatus.THINKING ||
            current.messages[0]?.id !== args.userMessageId
          ) {
            return;
          }

          await tx.statsChatMessage.create({
            data: {
              threadId: current.id,
              position: args.userMessagePosition + 1,
              role: StatsChatRole.ASSISTANT,
              content: agentRes.answer,
              model: agentRes.model,
              steps: stepsToJson(agentRes.steps),
            },
          });

          await tx.statsChatThread.update({
            where: { id: current.id },
            data: {
              status: StatsChatStatus.IDLE,
              thinkingStartedAt: null,
              lastError: null,
              updatedAt: new Date(),
            },
          });
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        const message = formatStoredError(err);
        try {
          await this.prisma.$transaction(async (tx) => {
            const current = await tx.statsChatThread.findFirst({
              where: { id: args.threadId, userId: args.user.id },
              include: {
                messages: { orderBy: { position: 'desc' }, take: 1 },
              },
            });
            if (
              !current ||
              current.status !== StatsChatStatus.THINKING ||
              current.messages[0]?.id !== args.userMessageId
            ) {
              return;
            }
            await tx.statsChatThread.update({
              where: { id: current.id },
              data: {
                status: StatsChatStatus.FAILED,
                thinkingStartedAt: null,
                lastError: message,
                updatedAt: new Date(),
              },
            });
          });
        } catch {
          /* thread deleted concurrently */
        }
      } finally {
        args.releaseSlot();
        const active = this.inFlightByThreadId.get(args.threadId);
        if (active?.controller === controller) {
          this.inFlightByThreadId.delete(args.threadId);
        }
      }
    })();

    this.inFlightByThreadId.set(args.threadId, {
      controller,
      userMessageId: args.userMessageId,
      promise,
    });
  }
}
