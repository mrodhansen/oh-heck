import type { Suit } from '../types/cards';

// The home screen and the exported scorecard use the same artwork in SVG and Canvas.
export const pips: Record<Suit, string> = {
  S: 'M12 1C9 5 2 8 2 14a5.4 5.4 0 0 0 9.2 3.8C11 20 10 21.7 8 23h8c-2-1.3-3-3-3.2-5.2A5.4 5.4 0 0 0 22 14C22 8 15 5 12 1Z',
  H: 'M12 22C9 18 1 13 1 7.6 1 1.3 9 .2 12 6c3-5.8 11-4.7 11 1.6C23 13 15 18 12 22Z',
  C: 'M12 1a5.4 5.4 0 0 0-3 10 5.4 5.4 0 1 0 2.2 6.6C11 20 10 21.7 8 23h8c-2-1.3-3-3-3.2-5.4A5.4 5.4 0 1 0 15 11a5.4 5.4 0 0 0-3-10Z',
  D: 'M12 0 21 12 12 24 3 12Z',
};

export const aceArt = {
  rank: 'M8 26v-1.4l2.2-.5 6-16.1h2.5l6.1 16.1 2 .5V26h-8v-1.4l2-.5-1.4-3.9h-6l-1.3 3.9 2.1.5V26Zm6.1-7.6h4.7l-2.3-6.7Z',
  border: 'M33 10h58q0 10 10 10v84',
  inlay: 'M55.5 53c-7.5 10-24 17.5-24 31a12 12 0 0 0 20 8.8m4-39.8c7.5 10 24 17.5 24 31a12 12 0 0 1-20 8.8',
  star: 'm55.5 64 3.7 12 10 4-10 3.5-3.7 12-3.7-12-10-3.5 10-4Z',
};

export const fanCards = [
  { suit: 'C', x: 15, y: 70, angle: -23 },
  { suit: 'H', x: 66, y: 30, angle: -5 },
  { suit: 'S', x: 123, y: 28, angle: 15 },
] as const;
