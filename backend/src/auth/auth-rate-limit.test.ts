import { describe, expect, it } from 'vitest';
import { ApiErrorCode, AppException } from '../common/api-error';
import { AuthRateLimitService } from './auth-rate-limit';

describe('AuthRateLimitService', () => {
  it('blocks registration from a single IP after 10 attempts per hour and recovers after the window', () => {
    const svc = new AuthRateLimitService();
    const base = Date.parse('2026-12-07T14:00:00.000Z');

    for (let i = 0; i < 10; i += 1) {
      svc.assertRegisterAllowed('203.0.113.10', base + i * 1_000);
      svc.recordRegister('203.0.113.10', base + i * 1_000);
    }

    let caught: unknown;
    try {
      svc.assertRegisterAllowed('203.0.113.10', base + 20_000);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AppException);
    const ex = caught as AppException;
    expect(ex.getStatus()).toBe(429);
    expect(ex.code).toBe(ApiErrorCode.RATE_LIMITED);
    expect(ex.details).toEqual([`resetAt:${new Date(base + 3_600_000).toISOString()}`]);

    // Window expires 1 hour after the first attempt
    expect(() =>
      svc.assertRegisterAllowed('203.0.113.10', base + 3_600_001),
    ).not.toThrow();
  });

  it('enforces the global hourly registration cap across distinct IPs', () => {
    const svc = new AuthRateLimitService();
    const base = Date.parse('2026-12-07T14:00:00.000Z');

    for (let i = 0; i < 30; i += 1) {
      const ip = `198.51.100.${i + 1}`;
      svc.assertRegisterAllowed(ip, base + i * 1_000);
      svc.recordRegister(ip, base + i * 1_000);
    }

    expect(() =>
      svc.assertRegisterAllowed('198.51.100.99', base + 60_000),
    ).toThrow(/temporarily paused/i);
  });

  it('rate-limits failed logins per (IP, identifier) and clears on success', () => {
    const svc = new AuthRateLimitService();
    const base = Date.parse('2026-12-07T14:00:00.000Z');

    for (let i = 0; i < 10; i += 1) {
      svc.assertLoginAllowed('203.0.113.20', 'Martin', base + i * 1_000);
      svc.recordLoginFailure('203.0.113.20', 'martin', base + i * 1_000);
    }

    expect(() =>
      svc.assertLoginAllowed('203.0.113.20', 'MARTIN', base + 30_000),
    ).toThrow(/Too many failed sign-in attempts/i);

    // Different username on the same IP is still allowed under the IP cap
    expect(() =>
      svc.assertLoginAllowed('203.0.113.20', 'otheruser', base + 30_000),
    ).not.toThrow();

    // Clearing failures allows sign-in again
    svc.clearLoginFailures('203.0.113.20', 'martin');
    expect(() =>
      svc.assertLoginAllowed('203.0.113.20', 'martin', base + 30_000),
    ).not.toThrow();
  });

  it('rate-limits credential stuffing across many accounts from one IP', () => {
    const svc = new AuthRateLimitService();
    const base = Date.parse('2026-12-07T14:00:00.000Z');

    for (let i = 0; i < 30; i += 1) {
      svc.assertLoginAllowed('203.0.113.50', `user${i}`, base + i * 1_000);
      svc.recordLoginFailure('203.0.113.50', `user${i}`, base + i * 1_000);
    }

    expect(() =>
      svc.assertLoginAllowed('203.0.113.50', 'freshuser', base + 60_000),
    ).toThrow(/Too many failed sign-in attempts/i);
  });
});
