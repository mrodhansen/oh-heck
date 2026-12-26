import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { getCachedGame, outboxAdd, outboxAll } from '../offline/db';
import { createLocalGame } from '../offline/localEngine';
import { CacheMissError, HttpError } from './errors';
import { getApiStatus, noteApiReady, noteApiStarting, resetApiStatusForTests } from './health';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});

afterEach(() => {
  resetApiStatusForTests();
  vi.unstubAllGlobals();
});

describe('Opening a shared game', () => {
  const game = createLocalGame(['Sam', 'Taylor'], 'Friday');
  const edit = {
    id: 'edit', type: 'updateNotes' as const, createdAt: game.createdAt,
    payload: { gameId: game.id, notes: [] },
  };

  function connect() {
    vi.stubGlobal('navigator', { onLine: true });
    noteApiReady();
    expect(getApiStatus()).toBe('ready');
  }

  it('can fetch a new game link after the server finishes starting', async () => {
    const fetch = vi.fn(async () => Response.json(game));
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('fetch', fetch);
    noteApiStarting();
    await expect(api.getGame(game.id)).rejects.toBeInstanceOf(CacheMissError);
    expect(fetch).not.toHaveBeenCalled();
    noteApiReady();
    await expect(api.getGame(game.id)).resolves.toMatchObject({ id: game.id, name: game.name });
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`/games/${game.id}`), expect.any(Object));
    expect(await getCachedGame(game.id)).toMatchObject({ id: game.id, name: game.name });
  });

  it('distinguishes an uncached offline link from a missing game on the server', async () => {
    const device = { onLine: false };
    vi.stubGlobal('navigator', device);
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ message: 'Game not found' }, { status: 404 })));
    noteApiStarting();
    expect(getApiStatus()).toBe('offline');
    await expect(api.getGame(game.id)).rejects.toThrow('Game not available offline');
    device.onLine = true;
    noteApiReady();
    await expect(api.getGame(game.id)).rejects.toBeInstanceOf(HttpError);
  });

  it('never displays or caches the wrong game when following a link', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...game, id: 'another-game' })));
    connect();
    await expect(api.getGame(game.id)).rejects.toThrow('different game');
    expect(await getCachedGame(game.id)).toBeUndefined();
    expect(await getCachedGame('another-game')).toBeUndefined();
  });

  it('keeps an unsynced result on the device instead of replacing it with an older copy', async () => {
    await outboxAdd(edit, { game, operation: edit });
    const fetch = vi.fn(async () => Response.json({ ...game, name: 'Older copy' }));
    vi.stubGlobal('fetch', fetch);
    connect();
    await expect(api.getGame(game.id)).resolves.toMatchObject({ name: 'Friday' });
    expect(fetch).not.toHaveBeenCalled();
    expect(await getCachedGame(game.id)).toEqual(game);
  });

  it('opens an uncached shared game independently of changes to other games', async () => {
    const other = {
      ...edit, payload: { ...edit.payload, gameId: 'another-game' },
    };
    await outboxAdd(other);
    const fetch = vi.fn(async () => Response.json(game));
    vi.stubGlobal('fetch', fetch);
    connect();
    await expect(api.getGame(game.id)).resolves.toMatchObject({ id: game.id });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`/games/${game.id}`), expect.any(Object));
    expect(await outboxAll()).toEqual([other]);
  });

  it('protects an edit saved locally while the server was sending older results', async () => {
    const fetch = vi.fn(async () => {
      await outboxAdd(edit, { game, operation: edit });
      return Response.json({ ...game, name: 'Older copy' });
    });
    vi.stubGlobal('fetch', fetch);
    connect();
    await expect(api.getGame(game.id)).resolves.toMatchObject({ name: 'Friday' });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await getCachedGame(game.id)).toEqual(game);
  });
});
