import type { GameDetail } from '../api';

type GameName = Pick<GameDetail, 'name' | 'playMode'>;
type GameIdentity = GameName & {
  players: readonly (string | { name: string })[];
};

// Online room names contain the join code. Only players in the room need it.
export function publicGameName(game: GameName) {
  return game.playMode === 'ONLINE' ? 'Online game' : game.name;
}

export function gameLabel(game: GameIdentity) {
  const names = game.players.map((player) => typeof player === 'string' ? player : player.name);
  const players = names.join(', ');
  const name = publicGameName(game)?.trim();
  const customName = name && name !== players && !isGeneratedName(name, names) ? name : null;
  return { title: customName ?? players, customName, players };
}

function isGeneratedName(name: string, players: string[]) {
  const separator = ' — ';
  const index = name.lastIndexOf(separator);
  if (index < 0 || !/\p{Nd}.*\p{Nd}[:.]\p{Nd}{2}/u.test(name.slice(index + separator.length))) return false;
  const original = name.slice(0, index);
  if (original === players.join(', ')) return true;
  // Linking the scorekeeper's account can replace their original name with a username.
  const seats = original.split(', ');
  return seats.length === players.length && seats.filter((seat, i) => seat !== players[i]).length === 1;
}
