import { describe, expect, it } from 'vitest';
import {
  ApiErrorCode,
  ApiStartingError,
  formatRateLimitNotice,
  HttpError,
  isApiStarting,
  isNetworkFailure,
  NetworkError,
  parseApiErrorBody,
  toUserMessage,
} from './errors';

describe('parseApiErrorBody', () => {
  it('reads the structured API body', () => {
    expect(
      parseApiErrorBody(
        {
          statusCode: 404,
          code: 'USER_NOT_FOUND',
          message: 'No account with that username',
        },
        404,
      ),
    ).toEqual({
      message: 'No account with that username',
      code: ApiErrorCode.USER_NOT_FOUND,
    });
  });

  it('reads Nest-style message arrays', () => {
    const parsed = parseApiErrorBody(
      { statusCode: 400, message: ['name must be longer than 0'], error: 'Bad Request' },
      400,
    );
    expect(parsed.message).toBe('name must be longer than 0');
  });

  it('maps email-already-taken copy', () => {
    expect(
      parseApiErrorBody(
        { statusCode: 409, message: 'Email already in use' },
        409,
      ).code,
    ).toBe(ApiErrorCode.EMAIL_TAKEN);
  });

  it('does not treat 404 as a network failure', () => {
    const parsed = parseApiErrorBody(
      { statusCode: 404, message: 'Game code not found' },
      404,
    );
    expect(parsed.code).toBe(ApiErrorCode.GAME_CODE_NOT_FOUND);
    expect(parsed.message).toBe('Game code not found');
  });
});

describe('toUserMessage', () => {
  it('keeps HTTP messages and network copy distinct', () => {
    expect(
      toUserMessage(
        new HttpError('No account with that username', 404, ApiErrorCode.USER_NOT_FOUND),
        'Failed',
      ),
    ).toBe('No account with that username');
    expect(toUserMessage(new NetworkError(), 'Failed')).toMatch(/connection/i);
    expect(toUserMessage(new ApiStartingError(), 'Failed')).toMatch(/starting/i);
  });
});

describe('isNetworkFailure', () => {
  it('treats a starting API as a fallback-to-local failure', () => {
    expect(isNetworkFailure(new NetworkError())).toBe(true);
    expect(isNetworkFailure(new ApiStartingError())).toBe(true);
    expect(isApiStarting(new ApiStartingError())).toBe(true);
    expect(
      isNetworkFailure(
        new HttpError('Nope', 404, ApiErrorCode.NOT_FOUND),
      ),
    ).toBe(false);
  });
});

describe('formatRateLimitNotice', () => {
  it('formats local reset time without quota numbers for 429 errors', () => {
    const now = new Date('2026-12-07T20:00:00.000Z');
    const inTenMin = new Date('2026-12-07T20:10:00.000Z');
    const err = new HttpError(
      'Limit reached',
      429,
      ApiErrorCode.RATE_LIMITED,
      [`resetAt:${inTenMin.toISOString()}`],
    );
    const notice = formatRateLimitNotice(err, 'the chat', now);
    expect(notice).toMatch(/reached your limit/i);
    expect(notice).toMatch(/10 minutes/i);
  });

  it('returns null for non-429 errors', () => {
    expect(
      formatRateLimitNotice(new HttpError('Bad', 400, ApiErrorCode.BAD_REQUEST)),
    ).toBeNull();
  });
});
