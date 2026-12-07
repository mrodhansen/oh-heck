import { Logger } from '@nestjs/common';

const logger = new Logger('AiProvider');

export type TokenUsage = {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonNegInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

export function scrubSecrets(text: string): string {
  return text
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted-key]')
    .replace(/Bearer\s+[0-9A-Za-z._~+/=-]{8,}/gi, 'Bearer [redacted]')
    .replace(/xai-[0-9A-Za-z_-]{10,}/gi, '[redacted-key]');
}

/**
 * Logs raw upstream provider error details server-side (with secrets scrubbed)
 * and returns a safe, plain-English error message for end users.
 */
export function safeAiProviderError(
  label: 'Gemini' | 'Grok',
  status: number,
  rawDetail?: string | null,
): string {
  if (rawDetail && rawDetail.trim()) {
    logger.warn(`${label} error (${status}): ${scrubSecrets(rawDetail.trim())}`);
  } else {
    logger.warn(`${label} error (${status})`);
  }

  if (status === 429) {
    return 'The AI service is temporarily rate-limited. Please wait a minute and try again.';
  }
  if (status === 401 || status === 403) {
    return 'The AI service is temporarily unavailable due to configuration.';
  }
  if (status >= 500) {
    return 'The AI service is temporarily unavailable. Please try again shortly.';
  }
  if (status === 400) {
    return 'The AI service could not process that request.';
  }
  return 'The AI service failed to respond. Please try again.';
}

/**
 * Extracts prompt/completion/total token usage from an OpenAI-compatible
 * completion response, always falling back to a conservative character-based
 * estimate if the provider omits usage fields so metering cannot be bypassed.
 */
export function extractTokenUsage(
  body: unknown,
  reqChars: number,
  resChars: number,
): TokenUsage {
  const estPrompt = Math.max(1, Math.ceil(Math.max(0, reqChars) / 4));
  const estCompletion = Math.max(1, Math.ceil(Math.max(0, resChars) / 4));

  if (!isRecord(body) || !isRecord(body.usage)) {
    return {
      promptTokens: estPrompt,
      completionTokens: estCompletion,
      totalTokens: estPrompt + estCompletion,
    };
  }

  const u = body.usage;
  const promptTokens = nonNegInt(u.prompt_tokens);
  const rawCompletion = nonNegInt(u.completion_tokens);
  const details = isRecord(u.completion_tokens_details)
    ? u.completion_tokens_details
    : null;
  const reasoningTokens = details ? nonNegInt(details.reasoning_tokens) : 0;
  const reportedTotal = nonNegInt(u.total_tokens);

  const completionTokens = Math.max(rawCompletion, reasoningTokens);
  const combined = Math.max(
    reportedTotal,
    promptTokens + rawCompletion,
    promptTokens + completionTokens,
  );

  if (combined === 0) {
    return {
      promptTokens: estPrompt,
      completionTokens: estCompletion,
      totalTokens: estPrompt + estCompletion,
    };
  }

  return {
    promptTokens: promptTokens || estPrompt,
    completionTokens: completionTokens || Math.max(1, combined - promptTokens),
    totalTokens: combined,
  };
}
