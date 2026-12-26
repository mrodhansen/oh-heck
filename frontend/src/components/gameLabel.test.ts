import { describe, expect, it } from 'vitest';
import { gameLabel } from './gameLabel';

describe('Game names', () => {
  const players = ['Alex', 'Blair'];

  it('does not repeat player names or dates from automatically named games', () => {
    for (const stamp of ['Dec 25, 3:02 PM', '25. dec. 15.02', '٢٥ ديسمبر، ١٥:٠٢']) {
      const name = `Alex, Blair — ${stamp}`;
      expect(gameLabel({ name, players })).toEqual({
        title: 'Alex, Blair', players: 'Alex, Blair', customName: null,
      });
    }
  });

  it('uses the same label for claimable seats and the game list', () => {
    const name = 'Alex, Blair — Dec 25, 3:02 PM';
    expect(gameLabel({ name, players: players.map((name) => ({ name })) })).toEqual(gameLabel({ name, players }));
    expect(gameLabel({ name: null, players }).title).toBe('Alex, Blair');
  });

  it('keeps the room code off the public online scoreboard and preserves chosen in-person titles', () => {
    const game = { name: 'Live 5791', players };
    expect(gameLabel({ ...game, playMode: 'ONLINE' })).toEqual({
      title: 'Online game', customName: 'Online game', players: 'Alex, Blair',
    });
    expect(gameLabel({ ...game, playMode: 'IN_PERSON' }).title).toBe(game.name);
  });

  it('recognizes an automatic title after an account replaces the original seat name', () => {
    const name = 'Alex Reed, Blair — Dec 25, 3:02 PM';
    expect(gameLabel({ name, players: ['alex7', 'Blair'] })).toEqual({
      title: 'alex7, Blair', players: 'alex7, Blair', customName: null,
    });
  });

  it('keeps chosen names, including names beginning with the list of players', () => {
    for (const name of ['Sunday lunch', 'Alex, Blair — Season 2026', 'Friday — Dec 25, 3:02 PM', 'Friends, family — Dec 25, 3:02 PM']) {
      expect(gameLabel({ name, players }).customName).toBe(name);
    }
  });
});
