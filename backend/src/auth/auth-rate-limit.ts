import { Injectable } from '@nestjs/common';
import { formatWaitDuration } from '../ai/ai-quota.service';
import { tooManyRequests } from '../common/api-error';

const REGISTER_WINDOW_MS = 60 * 60 * 1000;
const REGISTER_IP_LIMIT = 10;
const REGISTER_GLOBAL_LIMIT = 30;

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_KEY_LIMIT = 10;
const LOGIN_IP_LIMIT = 30;

const MAX_TRACKED_KEYS = 5_000;

function normalizeIp(ip: string | undefined): string {
  const trimmed = ip?.trim();
  return trimmed ? trimmed.toLowerCase() : 'unknown';
}

function normalizeIdentifier(identifier: string): string {
  return identifier.trim().toLowerCase();
}

function pruneTimestamps(
  list: number[],
  cutoff: number,
): number[] {
  if (list.length === 0) return list;
  let firstValid = 0;
  while (firstValid < list.length && list[firstValid]! < cutoff) {
    firstValid += 1;
  }
  return firstValid === 0 ? list : list.slice(firstValid);
}

function pruneMap(
  map: Map<string, number[]>,
  cutoff: number,
): void {
  for (const [key, list] of map.entries()) {
    const next = pruneTimestamps(list, cutoff);
    if (next.length === 0) {
      map.delete(key);
    } else if (next !== list) {
      map.set(key, next);
    }
  }
  // Hard cap on tracked keys so a spoofed-IP flood cannot exhaust memory.
  while (map.size > MAX_TRACKED_KEYS) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

@Injectable()
export class AuthRateLimitService {
  private readonly registerByIp = new Map<string, number[]>();
  private registerGlobal: number[] = [];

  private readonly loginFailuresByKey = new Map<string, number[]>();
  private readonly loginFailuresByIp = new Map<string, number[]>();

  assertRegisterAllowed(rawIp: string | undefined, nowMs = Date.now()): void {
    const ip = normalizeIp(rawIp);
    const cutoff = nowMs - REGISTER_WINDOW_MS;

    const ipList = pruneTimestamps(this.registerByIp.get(ip) ?? [], cutoff);
    if (ipList.length === 0) {
      this.registerByIp.delete(ip);
    } else {
      this.registerByIp.set(ip, ipList);
    }

    if (ipList.length >= REGISTER_IP_LIMIT) {
      const resetAt = new Date(ipList[0]! + REGISTER_WINDOW_MS);
      throw tooManyRequests(
        `Too many sign-up attempts. Please try again ${formatWaitDuration(resetAt, nowMs)}.`,
        [`resetAt:${resetAt.toISOString()}`],
      );
    }

    this.registerGlobal = pruneTimestamps(this.registerGlobal, cutoff);
    if (this.registerGlobal.length >= REGISTER_GLOBAL_LIMIT) {
      const resetAt = new Date(this.registerGlobal[0]! + REGISTER_WINDOW_MS);
      throw tooManyRequests(
        `Sign-ups are temporarily paused due to high traffic. Please try again ${formatWaitDuration(resetAt, nowMs)}.`,
        [`resetAt:${resetAt.toISOString()}`],
      );
    }
  }

  recordRegister(rawIp: string | undefined, nowMs = Date.now()): void {
    const ip = normalizeIp(rawIp);
    const cutoff = nowMs - REGISTER_WINDOW_MS;
    if (this.registerByIp.size >= MAX_TRACKED_KEYS) {
      pruneMap(this.registerByIp, cutoff);
    }
    const list = pruneTimestamps(this.registerByIp.get(ip) ?? [], cutoff);
    list.push(nowMs);
    this.registerByIp.set(ip, list);

    this.registerGlobal = pruneTimestamps(this.registerGlobal, cutoff);
    this.registerGlobal.push(nowMs);
  }

  assertLoginAllowed(
    rawIp: string | undefined,
    identifier: string,
    nowMs = Date.now(),
  ): void {
    const ip = normalizeIp(rawIp);
    const key = `${ip}|${normalizeIdentifier(identifier)}`;
    const cutoff = nowMs - LOGIN_WINDOW_MS;

    const keyList = pruneTimestamps(
      this.loginFailuresByKey.get(key) ?? [],
      cutoff,
    );
    if (keyList.length === 0) {
      this.loginFailuresByKey.delete(key);
    } else {
      this.loginFailuresByKey.set(key, keyList);
    }

    if (keyList.length >= LOGIN_KEY_LIMIT) {
      const resetAt = new Date(keyList[0]! + LOGIN_WINDOW_MS);
      throw tooManyRequests(
        `Too many failed sign-in attempts. Please try again ${formatWaitDuration(resetAt, nowMs)}.`,
        [`resetAt:${resetAt.toISOString()}`],
      );
    }

    const ipList = pruneTimestamps(
      this.loginFailuresByIp.get(ip) ?? [],
      cutoff,
    );
    if (ipList.length === 0) {
      this.loginFailuresByIp.delete(ip);
    } else {
      this.loginFailuresByIp.set(ip, ipList);
    }

    if (ipList.length >= LOGIN_IP_LIMIT) {
      const resetAt = new Date(ipList[0]! + LOGIN_WINDOW_MS);
      throw tooManyRequests(
        `Too many failed sign-in attempts. Please try again ${formatWaitDuration(resetAt, nowMs)}.`,
        [`resetAt:${resetAt.toISOString()}`],
      );
    }
  }

  recordLoginFailure(
    rawIp: string | undefined,
    identifier: string,
    nowMs = Date.now(),
  ): void {
    const ip = normalizeIp(rawIp);
    const key = `${ip}|${normalizeIdentifier(identifier)}`;
    const cutoff = nowMs - LOGIN_WINDOW_MS;

    if (this.loginFailuresByKey.size >= MAX_TRACKED_KEYS) {
      pruneMap(this.loginFailuresByKey, cutoff);
    }
    const keyList = pruneTimestamps(
      this.loginFailuresByKey.get(key) ?? [],
      cutoff,
    );
    keyList.push(nowMs);
    this.loginFailuresByKey.set(key, keyList);

    if (this.loginFailuresByIp.size >= MAX_TRACKED_KEYS) {
      pruneMap(this.loginFailuresByIp, cutoff);
    }
    const ipList = pruneTimestamps(
      this.loginFailuresByIp.get(ip) ?? [],
      cutoff,
    );
    ipList.push(nowMs);
    this.loginFailuresByIp.set(ip, ipList);
  }

  clearLoginFailures(rawIp: string | undefined, identifier: string): void {
    const ip = normalizeIp(rawIp);
    const key = `${ip}|${normalizeIdentifier(identifier)}`;
    this.loginFailuresByKey.delete(key);
  }
}
