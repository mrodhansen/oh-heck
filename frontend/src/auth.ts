import { httpRequest, setAuthToken } from './api/http';
import type { StatsPlayer } from './api';
import { requireSyncedGameForClaim } from './offline/gameList';
import { MAX_PLAYER_NAME_LENGTH } from './offline/rules';

export type AuthUser = {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  email: string | null;
  createdAt: string;
};

export function accountDisplayName(
  user: Pick<AuthUser, 'firstName' | 'lastName'>,
): string {
  return `${user.firstName} ${user.lastName}`.replace(/\s+/g, ' ').trim();
}

export function accountPlayerName(
  user: Pick<AuthUser, 'username' | 'firstName' | 'lastName'>,
): string {
  const fullName = accountDisplayName(user);
  return fullName.length <= MAX_PLAYER_NAME_LENGTH ? fullName : user.username;
}

export function accountNameNeedles(
  user: Pick<AuthUser, 'username' | 'firstName' | 'lastName'>,
): string[] {
  const names = [
    user.username,
    user.firstName,
    accountDisplayName(user),
  ]
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(names)];
}

export type ClaimableGame = {
  id: string;
  name: string | null;
  status: 'SETUP' | 'BIDDING' | 'PLAYING' | 'COMPLETED';
  playMode: 'IN_PERSON' | 'ONLINE';
  createdAt: string;
  finishedAt: string | null;
  players: {
    id: string;
    name: string;
    seatIndex: number;
    userId: string | null;
    claimable: boolean;
  }[];
};

export function matchingClaimablePlayers(
  game: ClaimableGame,
  user: Pick<AuthUser, 'username' | 'firstName' | 'lastName'>,
): ClaimableGame['players'] {
  const needles = accountNameNeedles(user);
  return game.players.filter(
    (p) => p.claimable && needles.includes(p.name.trim().toLowerCase()),
  );
}

export const authApi = {
  me: () => httpRequest<{ user: AuthUser | null }>('/auth/me'),

  register: async (data: {
    username: string;
    firstName: string;
    lastName: string;
    email?: string;
    password: string;
  }) => {
    const res = await httpRequest<{ user: AuthUser; token: string }>(
      '/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    );
    setAuthToken(res.token);
    return res;
  },

  login: async (username: string, password: string) => {
    const res = await httpRequest<{ user: AuthUser; token: string }>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      },
    );
    setAuthToken(res.token);
    return res;
  },

  logout: async () => {
    try {
      return await httpRequest<{ ok: boolean }>('/auth/logout', {
        method: 'POST',
      });
    } finally {
      setAuthToken(null);
    }
  },

  update: (data: { password: string }) =>
    httpRequest<{ user: AuthUser }>('/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  myStats: () =>
    httpRequest<{ user: AuthUser; stats: StatsPlayer | null }>(
      '/auth/me/stats',
    ),

  claimable: () => httpRequest<ClaimableGame[]>('/auth/me/claimable'),

  claim: async (gameId: string, playerId: string) => {
    await requireSyncedGameForClaim(gameId);
    return httpRequest<{ ok: boolean; alreadyClaimed?: boolean }>(
      `/auth/games/${gameId}/claim`,
      {
        method: 'POST',
        body: JSON.stringify({ playerId }),
      },
    );
  },
};

export async function claimSelectedGames(
  games: ClaimableGame[],
  ids: readonly string[],
  user: Pick<AuthUser, 'username' | 'firstName' | 'lastName'>,
  onClaimed?: (gameId: string) => void,
): Promise<{ claimedIds: string[] }> {
  const claimedIds: string[] = [];
  for (const id of ids) {
    const game = games.find((g) => g.id === id);
    if (!game) {
      throw new Error('Game is no longer claimable');
    }
    const seats = matchingClaimablePlayers(game, user);
    if (seats.length !== 1) {
      throw new Error(
        seats.length === 0
          ? `No matching seat in ${game.name ?? 'game'}`
          : `Multiple matching seats in ${game.name ?? 'game'}`,
      );
    }
    const seat = seats[0];
    if (!seat) {
      throw new Error(`No matching seat in ${game.name ?? 'game'}`);
    }
    await authApi.claim(game.id, seat.id);
    claimedIds.push(id);
    onClaimed?.(id);
  }
  return { claimedIds };
}
