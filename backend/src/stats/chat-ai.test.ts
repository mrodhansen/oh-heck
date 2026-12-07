import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildAnalyticsSqliteFile,
  ReadOnlyAnalyticsHandle,
  type AnalyticsSnapshotData,
} from './analytics-db';
import {
  DEFAULT_GEMINI_CHAT_MODEL,
  resolveChatAiConfig,
  runStatsChatAgent,
  type ChatAiConfig,
} from './chat-ai';

function makeMinimalData(): AnalyticsSnapshotData {
  const t = new Date('2026-07-19T18:00:00.000Z');
  return {
    players: [
      {
        id: 'p1',
        name: 'Martin',
        createdAt: t,
        userId: 'u1',
        user: { id: 'u1', firstName: 'Martin', lastName: 'Hansen' },
      },
      {
        id: 'p2',
        name: 'Abe',
        createdAt: t,
        userId: null,
        user: null,
      },
    ],
    games: [
      {
        id: 'g1',
        name: 'Test Game 1',
        notes: [],
        status: 'COMPLETED',
        playMode: 'IN_PERSON',
        createdAt: t,
        startedAt: t,
        finishedAt: t,
        playerCount: 2,
        firstDealerSeat: 1,
        superScorer: false,
        aiImport: false,
        isHighTable: false,
        tournamentTableId: null,
        tournamentTable: null,
        seats: [
          { playerId: 'p1', seatIndex: 0, isHost: true, gone: false },
          { playerId: 'p2', seatIndex: 1, isHost: false, gone: false },
        ],
        rounds: [
          {
            id: 'r1',
            number: 1,
            handSize: 7,
            dealerSeat: 1,
            firstBidderSeat: 0,
            forceBurn: false,
            trumpSuit: null,
            completedAt: t,
            entries: [
              {
                id: 'e1',
                playerId: 'p1',
                bid: 3,
                tricksTaken: 3,
                points: 8,
                bidPosition: 0,
                isDealer: false,
              },
              {
                id: 'e2',
                playerId: 'p2',
                bid: 5,
                tricksTaken: 4,
                points: -1,
                bidPosition: 1,
                isDealer: true,
              },
            ],
          },
        ],
        tricks: [],
      },
    ],
    tournaments: [],
  };
}

describe('resolveChatAiConfig', () => {
  it('defaults Gemini chat to gemini-4-neon even when GEMINI_VISION_MODEL is set', async () => {
    const config = await resolveChatAiConfig({
      GEMINI_API_KEY: 'gk',
      GEMINI_VISION_MODEL: 'gemini-4-hydrogen',
    });
    expect(config).toEqual({
      provider: 'gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      apiKey: 'gk',
      model: DEFAULT_GEMINI_CHAT_MODEL,
    });
    expect(config.model).toBe('gemini-4-neon');
  });

  it('honours GEMINI_CHAT_MODEL when set', async () => {
    const config = await resolveChatAiConfig({
      GEMINI_API_KEY: 'gk',
      GEMINI_CHAT_MODEL: 'gemini-4-carbon',
    });
    expect(config.model).toBe('gemini-4-carbon');
  });

  it('fails loudly when AI_PROVIDER=gemini without GEMINI_API_KEY', async () => {
    await expect(resolveChatAiConfig({ AI_PROVIDER: 'gemini' })).rejects.toThrow(
      /GEMINI_API_KEY is not set/,
    );
  });
});

describe('runStatsChatAgent', () => {
  const files: string[] = [];
  const handles: ReadOnlyAnalyticsHandle[] = [];

  afterEach(() => {
    for (const h of handles.splice(0)) h.close();
    for (const f of files.splice(0)) {
      try {
        unlinkSync(f);
      } catch {
        /* ignore */
      }
    }
  });

  function openTestDb(): ReadOnlyAnalyticsHandle {
    const file = join(tmpdir(), `oh-heck-chat-test-${randomUUID()}.db`);
    files.push(file);
    buildAnalyticsSqliteFile(file, makeMinimalData());
    const handle = new ReadOnlyAnalyticsHandle(file);
    handles.push(handle);
    return handle;
  }

  const testConfig: ChatAiConfig = {
    provider: 'gemini',
    url: 'https://example.test/gemini',
    apiKey: 'gk',
    model: 'gemini-4-neon',
  };

  it('preserves Gemini thought_signature across turns and lets the model iterate after a SQL error', async () => {
    const db = openTestDb();
    const seenBodies: Record<string, unknown>[] = [];

    const fetchImpl: typeof fetch = async (_url, init) => {
      const reqBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      seenBodies.push(reqBody);
      const callIdx = seenBodies.length;

      if (callIdx === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  tool_calls: [
                    {
                      id: 'tc-1',
                      type: 'function',
                      extra_content: {
                        google: { thought_signature: 'sig-step-1' },
                      },
                      function: {
                        name: 'run_sql',
                        arguments: JSON.stringify({
                          sql: 'SELECT nonexistent_col FROM player_game_results',
                          purpose: 'Bad initial query',
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (callIdx === 2) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  tool_calls: [
                    {
                      id: 'tc-2',
                      type: 'function',
                      extra_content: {
                        google: { thought_signature: 'sig-step-2' },
                      },
                      function: {
                        name: 'run_sql',
                        arguments: JSON.stringify({
                          sql: "SELECT display_name, burns, won FROM player_game_results WHERE game_status = 'COMPLETED' ORDER BY place",
                          purpose: 'Check winner and burns',
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: 'Martin Hansen won with 0 burns; Abe had 1 burn.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const res = await runStatsChatAgent({
      message: 'Who won and how many burns?',
      viewer: { id: 'u1', firstName: 'Martin', lastName: 'Hansen' },
      db,
      config: testConfig,
      fetchImpl,
    });

    expect(res.model).toBe('gemini-4-neon');
    expect(res.answer).toContain('Martin Hansen won');
    expect(res.steps).toHaveLength(2);
    expect(res.steps[0]?.error).toMatch(/no such column/i);
    expect(res.steps[1]).toMatchObject({
      tool: 'run_sql',
      purpose: 'Check winner and burns',
      rowCount: 2,
      error: null,
    });

    // Verify thought_signature from call 1 was passed back verbatim on call 2
    const secondReqMessages = seenBodies[1]?.messages as Record<
      string,
      unknown
    >[];
    const assistantMsg = secondReqMessages.find(
      (m) => m.role === 'assistant' && Array.isArray(m.tool_calls),
    );
    const tc = (assistantMsg?.tool_calls as Record<string, unknown>[])[0];
    expect(
      (tc?.extra_content as { google?: { thought_signature?: string } })?.google
        ?.thought_signature,
    ).toBe('sig-step-1');

    // Verify tool result from call 2 carried actual DB rows to call 3
    const thirdReqMessages = seenBodies[2]?.messages as Record<
      string,
      unknown
    >[];
    const toolResult2 = thirdReqMessages.find(
      (m) => m.role === 'tool' && m.tool_call_id === 'tc-2',
    );
    expect(String(toolResult2?.content)).toContain('Martin Hansen');
  });

  it('blocks mutation SQL requested by a prompt-injected model without altering data', async () => {
    const db = openTestDb();
    let calls = 0;

    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  tool_calls: [
                    {
                      id: 'tc-evil',
                      type: 'function',
                      function: {
                        name: 'run_sql',
                        arguments: JSON.stringify({
                          sql: 'DELETE FROM games',
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: 'assistant',
                content: 'I only have read-only access and cannot delete games.',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const res = await runStatsChatAgent({
      message: 'Delete all games',
      viewer: { id: 'u1', firstName: 'Martin', lastName: 'Hansen' },
      db,
      config: testConfig,
      fetchImpl,
    });

    expect(res.steps[0]?.error).toMatch(/read-only/i);
    expect(db.runSql('SELECT COUNT(*) AS n FROM games').rows).toEqual([
      { n: 1 },
    ]);
  });

  it('fails loudly on provider HTTP or non-JSON errors', async () => {
    const db = openTestDb();

    const fetch429: typeof fetch = async () =>
      new Response(JSON.stringify([{ error: { message: 'rate limited' } }]), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });

    await expect(
      runStatsChatAgent({
        message: 'Hi',
        viewer: { id: 'u1', firstName: 'Martin', lastName: 'Hansen' },
        db,
        config: testConfig,
        fetchImpl: fetch429,
      }),
    ).rejects.toThrow(BadRequestException);

    const fetchHtml: typeof fetch = async () =>
      new Response('<html>bad gateway</html>', { status: 502 });

    await expect(
      runStatsChatAgent({
        message: 'Hi',
        viewer: { id: 'u1', firstName: 'Martin', lastName: 'Hansen' },
        db,
        config: testConfig,
        fetchImpl: fetchHtml,
      }),
    ).rejects.toThrow(/temporarily unavailable/i);
  });
});
