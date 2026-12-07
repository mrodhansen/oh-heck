import { describe, expect, it } from 'vitest';
import type { StatsChatSummary, StatsChatThreadDetail } from '../api';
import {
  extractStoredRateLimitNotice,
  stripStoredErrorPrefix,
  upsertThreadSummary,
} from './statsChatStorage';

describe('statsChatStorage', () => {
  it('parses stored mid-run rate-limit errors into a local reset notice', () => {
    const now = new Date('2026-12-07T14:00:00.000Z');
    const resetAt = new Date('2026-12-07T14:15:00.000Z');
    const raw = `[resetAt:${resetAt.toISOString()}] You have reached your usage limit.`;

    const notice = extractStoredRateLimitNotice(raw, now);
    expect(notice).toContain("You've reached your limit");
    expect(notice).toContain('15 minutes');
    expect(stripStoredErrorPrefix(raw)).toBe(
      'You have reached your usage limit.',
    );
    expect(extractStoredRateLimitNotice('Regular error', now)).toBeNull();
    expect(stripStoredErrorPrefix('Regular error')).toBe('Regular error');
  });

  it('upserts and moves the updated chat thread to the top of the list', () => {
    const existing: StatsChatSummary[] = [
      {
        id: 't-new',
        title: 'Newer',
        status: 'idle',
        lastError: null,
        createdAt: '2026-12-07T11:00:00.000Z',
        updatedAt: '2026-12-07T11:00:00.000Z',
        messageCount: 2,
      },
      {
        id: 't-old',
        title: 'Older',
        status: 'thinking',
        lastError: null,
        createdAt: '2026-12-07T10:00:00.000Z',
        updatedAt: '2026-12-07T10:00:00.000Z',
        messageCount: 2,
      },
    ];
    const updated: StatsChatThreadDetail = {
      id: 't-old',
      title: 'Older',
      status: 'idle',
      lastError: null,
      createdAt: '2026-12-07T10:00:00.000Z',
      updatedAt: '2026-12-07T12:00:00.000Z',
      messages: [
        {
          id: '1',
          position: 0,
          role: 'user',
          content: 'a',
          model: null,
          steps: [],
          createdAt: '2026-12-07T10:00:00.000Z',
        },
        {
          id: '2',
          position: 1,
          role: 'assistant',
          content: 'b',
          model: 'gemini-4-neon',
          steps: [],
          createdAt: '2026-12-07T10:00:01.000Z',
        },
        {
          id: '3',
          position: 2,
          role: 'user',
          content: 'c',
          model: null,
          steps: [],
          createdAt: '2026-12-07T12:00:00.000Z',
        },
        {
          id: '4',
          position: 3,
          role: 'assistant',
          content: 'd',
          model: 'gemini-4-neon',
          steps: [],
          createdAt: '2026-12-07T12:00:01.000Z',
        },
      ],
    };

    const next = upsertThreadSummary(existing, updated);
    expect(next.map((t) => t.id)).toEqual(['t-old', 't-new']);
    expect(next[0]?.messageCount).toBe(4);
  });
});
