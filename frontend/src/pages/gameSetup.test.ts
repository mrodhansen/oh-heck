import { describe, expect, it } from 'vitest';
import { emptySeat, prepareSeats, startingPlayers } from './gameSetup';

describe('Setting up a game', () => {
  const sam = { ...emptySeat(), name: 'Sam', userId: 'sam' };
  const jo = { ...emptySeat(), name: 'Jo' };
  const lee = { ...emptySeat(), name: 'Lee' };

  it('keeps the dealer and linked account after a correction and a removed seat', () => {
    const corrected = { ...sam, name: ' Samuel ', dealer: true };
    const result = prepareSeats([emptySeat(), jo, corrected, lee]);
    expect(result).toEqual({ seats: [jo, { ...corrected, name: 'Samuel' }, lee] });
    if ('error' in result) throw new Error(result.error);
    expect(startingPlayers(result.seats, 'sam')).toEqual({
      names: ['Lee', 'Jo', 'Samuel'],
      playerUserIds: [null, null, 'sam'],
    });
  });

  it('defaults to the last remaining seat when the dealer is cleared', () => {
    expect(prepareSeats([jo, { ...sam, name: '  ', dealer: true }, lee, emptySeat()]))
      .toEqual({ seats: [jo, { ...lee, dealer: true }] });
    expect(lee.dealer).toBe(false);
  });

  it('does not link a seat to a different account or start without a dealer', () => {
    expect(startingPlayers([sam, { ...jo, dealer: true }], 'someone-else').playerUserIds).toBeUndefined();
    expect(() => startingPlayers([sam, jo], 'sam')).toThrow('Choose a dealer');
  });

  it('rejects an incomplete or duplicate roster after trimming names', () => {
    expect(prepareSeats([sam, emptySeat()])).toEqual({ error: 'Enter at least two player names.' });
    expect(prepareSeats([sam, { ...jo, name: ' SAM ' }]))
      .toEqual({ error: 'Give each player a different name.' });
  });
});
