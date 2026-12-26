import type { Suit } from '../types/cards';

export const suitName: Record<Suit, string> = {
  C: 'clubs',
  D: 'diamonds',
  H: 'hearts',
  S: 'spades',
};

export function rankLabel(rank: string): string {
  return rank === 'T' ? '10' : rank;
}

export function isRed(suit: Suit): boolean {
  return suit === 'H' || suit === 'D';
}
