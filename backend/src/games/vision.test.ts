import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  SCORECARD_PROMPT,
  assertImageSize,
  providerErrorMessage,
  readScorecard,
  resolveVisionConfig,
  splitImagePayload,
  visionProvider,
  type VisionConfig,
} from './vision';

describe('SCORECARD_PROMPT', () => {
  it('pins the paper-sheet layout so bid and tricks are not swapped', () => {
    expect(SCORECARD_PROMPT).toMatch(/BID \/ TRICKS TAKEN/);
    expect(SCORECARD_PROMPT).toMatch(/LEFT or TOP of the slash = bid/);
    expect(SCORECARD_PROMPT).toMatch(/RIGHT or BOTTOM of the slash = tricksTaken/);
    expect(SCORECARD_PROMPT).toMatch(/7, 6, 5, 4, 3, 2, 1, 2, 3, 4, 5, 6, 7/);
    expect(SCORECARD_PROMPT).toMatch(/RUNNING TOTAL/);
    expect(SCORECARD_PROMPT).toMatch(/letters "FB"/);
    expect(SCORECARD_PROMPT).toMatch(/sum of tricksTaken across players MUST equal/);
  });
});

describe('splitImagePayload', () => {
  it('reads a JPEG data URL', () => {
    const raw = 'data:image/jpeg;base64,abcd+/==';
    expect(splitImagePayload(raw)).toEqual({
      base64: 'abcd+/==',
      mimeType: 'image/jpeg',
    });
  });

  it('rejects an unsupported data URL mime', () => {
    expect(() => splitImagePayload('data:image/gif;base64,aaaa')).toThrow(
      /JPEG, PNG, or WebP/,
    );
  });
});

describe('assertImageSize', () => {
  it('rejects tiny payloads', () => {
    expect(() => assertImageSize('abc')).toThrow(/empty/);
  });
});

describe('visionProvider', () => {
  it('picks Gemini when a Gemini key is present', () => {
    expect(visionProvider({ GEMINI_API_KEY: 'k' })).toBe('gemini');
  });

  it('falls back to xAI when nothing is configured', () => {
    expect(visionProvider({})).toBe('xai');
  });

  it('lets AI_PROVIDER override the key-based default', () => {
    expect(visionProvider({ AI_PROVIDER: 'xai', GEMINI_API_KEY: 'k' })).toBe(
      'xai',
    );
  });

  it('rejects an unknown AI_PROVIDER instead of guessing', () => {
    expect(() => visionProvider({ AI_PROVIDER: 'openai' })).toThrow(
      /AI_PROVIDER must be "gemini" or "xai"/,
    );
  });
});

describe('resolveVisionConfig', () => {
  it('uses the Gemini endpoint and default model', async () => {
    const config = await resolveVisionConfig({ GEMINI_API_KEY: 'gk' });
    expect(config).toEqual({
      provider: 'gemini',
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      apiKey: 'gk',
      model: 'gemini-4-hydrogen',
    });
  });

  it('honours GEMINI_VISION_MODEL', async () => {
    const config = await resolveVisionConfig({
      GEMINI_API_KEY: 'gk',
      GEMINI_VISION_MODEL: 'gemini-3.8-flash',
    });
    expect(config.model).toBe('gemini-3.8-flash');
  });

  it('fails loudly when gemini is selected without a key', async () => {
    await expect(resolveVisionConfig({ AI_PROVIDER: 'gemini' })).rejects.toThrow(
      /GEMINI_API_KEY is not set/,
    );
  });

  it('keeps the xAI path when neither provider is configured', async () => {
    const prevKey = process.env.XAI_API_KEY;
    const prevPath = process.env.OPENCODE_AUTH_PATH;
    delete process.env.XAI_API_KEY;
    process.env.OPENCODE_AUTH_PATH = '/tmp/oh-heck-missing-opencode-auth.json';
    try {
      await expect(resolveVisionConfig({})).rejects.toThrow(BadRequestException);
      await expect(resolveVisionConfig({})).rejects.toThrow(
        /XAI_API_KEY and OpenCode/,
      );
    } finally {
      if (prevKey !== undefined) process.env.XAI_API_KEY = prevKey;
      else delete process.env.XAI_API_KEY;
      if (prevPath !== undefined) process.env.OPENCODE_AUTH_PATH = prevPath;
      else delete process.env.OPENCODE_AUTH_PATH;
    }
  });
});

const gemini: VisionConfig = {
  provider: 'gemini',
  url: 'https://example.test/gemini',
  apiKey: 'gk',
  model: 'gemini-4-hydrogen',
};

describe('readScorecard', () => {
  it('returns the assistant text and sends the image as a data URL', async () => {
    let seenUrl = '';
    let seenBody: unknown;
    let seenUsage: { model: string; totalTokens: number } | null = null;
    const fetchImpl: typeof fetch = async (url, init) => {
      seenUrl = String(url);
      seenBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: '{"ok":true}' } }],
          usage: {
            prompt_tokens: 1200,
            completion_tokens: 300,
            total_tokens: 1500,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const text = await readScorecard({
      base64: 'a'.repeat(40),
      mimeType: 'image/png',
      config: gemini,
      fetchImpl,
      onUsage: ({ model, usage }) => {
        seenUsage = { model, totalTokens: usage.totalTokens };
      },
    });

    expect(text).toBe('{"ok":true}');
    expect(seenUrl).toBe(gemini.url);
    expect(seenUsage).toEqual({
      model: 'gemini-4-hydrogen',
      totalTokens: 1500,
    });
    expect(seenBody).toMatchObject({
      model: 'gemini-4-hydrogen',
      max_tokens: 4096,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: { url: `data:image/png;base64,${'a'.repeat(40)}` },
            },
            { type: 'text', text: SCORECARD_PROMPT },
          ],
        },
      ],
    });
  });

  it('sanitizes upstream 429 API error messages without leaking raw provider text', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: { message: 'quota exceeded for key AIzaSySecretKey1234567890' },
        }),
        {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    const err = await readScorecard({
      base64: 'a'.repeat(40),
      mimeType: 'image/jpeg',
      config: gemini,
      fetchImpl,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    const msg = (err as Error).message;
    expect(msg).toMatch(/temporarily rate-limited/i);
    expect(msg).not.toContain('AIzaSy');
  });

  it('returns a safe unavailable message when the provider returns non-JSON 502', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response('not json', { status: 502 });
    await expect(
      readScorecard({
        base64: 'a'.repeat(40),
        mimeType: 'image/jpeg',
        config: gemini,
        fetchImpl,
      }),
    ).rejects.toThrow(/temporarily unavailable/i);
  });
});

describe('providerErrorMessage', () => {
  it('reads a wrapped error object', () => {
    expect(providerErrorMessage({ error: { message: 'boom' } })).toBe('boom');
  });

  it('reads an error array, which is how Gemini reports bad requests', () => {
    expect(
      providerErrorMessage([{ error: { code: 400, message: 'bad request' } }]),
    ).toBe('bad request');
  });

  it('returns null when there is no error', () => {
    expect(providerErrorMessage({ choices: [] })).toBeNull();
  });
});
