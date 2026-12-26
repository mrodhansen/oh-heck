import { rotateDealerLast } from '../../../backend/src/tournaments/table-balance';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 7;

export type Seat = { name: string; userId: string | null; dealer: boolean };

export function emptySeat(): Seat {
  return { name: '', userId: null, dealer: false };
}

export function prepareSeats(draft: readonly Seat[]): { seats: Seat[] } | { error: string } {
  const seats = draft
    .map((seat) => ({ ...seat, name: seat.name.trim() }))
    .filter((seat) => seat.name);
  if (seats.length < MIN_PLAYERS) return { error: 'Enter at least two player names.' };
  if (seats.length > MAX_PLAYERS) return { error: `Only ${MAX_PLAYERS} players can play at one table.` };
  if (new Set(seats.map((seat) => seat.name.toLowerCase())).size !== seats.length) {
    return { error: 'Give each player a different name.' };
  }

  // Keep the chosen dealer when someone goes back to correct a name.
  if (!seats.some((seat) => seat.dealer)) seats[seats.length - 1].dealer = true;
  return { seats };
}

export function startingPlayers(seats: Seat[], signedInId: string | undefined) {
  const dealer = seats.findIndex((seat) => seat.dealer);
  if (dealer < 0) throw new Error('Choose a dealer to start the game.');
  const ordered = rotateDealerLast(seats, dealer);
  const playerUserIds = ordered.map((seat) => seat.userId === signedInId ? seat.userId : null);
  return {
    names: ordered.map((seat) => seat.name),
    playerUserIds: playerUserIds.some((id) => id !== null) ? playerUserIds : undefined,
  };
}
