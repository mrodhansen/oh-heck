import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { CacheMissError, HttpError, toUserMessage } from '../api/errors';
import { getLastSyncError, onSyncChange } from '../offline/sync';
import { useApiStatus } from '../useOnline';
import { useSocketRoom } from '../useSocketRoom';

export function usePageData<T>(load: () => Promise<T>, failure: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<{ message: string; status?: number } | null>(null);
  const status = useApiStatus();
  const version = useRef(0);

  const update = useCallback((next: T) => {
    // A saved change takes precedence over reads that began before it.
    version.current++;
    setData(next);
    setError(null);
  }, []);

  const refresh = useCallback(async () => {
    const request = ++version.current;
    setError(null);
    try {
      const next = await load();
      if (request === version.current) update(next);
    } catch (e) {
      if (request !== version.current) return;
      // A missing local copy is expected until the first connection is ready.
      if (e instanceof CacheMissError && (status === 'waking' || status === 'unknown')) return;
      setError({ message: toUserMessage(e, failure), status: e instanceof HttpError ? e.status : undefined });
    }
  }, [load, failure, status, update]);

  useEffect(() => {
    void refresh();
    return () => { version.current++; };
  }, [refresh]);

  return { data, error: error?.message ?? null, errorStatus: error?.status, update, refresh };
}

export function useSyncedData<T>(
  load: () => Promise<T>,
  room: string | null,
  event: string,
  failure: string,
) {
  const result = usePageData(load, failure);
  const { refresh } = result;
  useEffect(() => onSyncChange(() => {
    if (!getLastSyncError()) void refresh();
  }), [refresh]);
  useSocketRoom(room, event, refresh);
  return result;
}

export function useGameData(id: string | undefined) {
  const load = useCallback(() => {
    if (!id) throw new Error('Game not found');
    return api.getGame(id);
  }, [id]);
  return useSyncedData(load, id ? `game:${id}` : null, 'game:update', 'Could not load game');
}
