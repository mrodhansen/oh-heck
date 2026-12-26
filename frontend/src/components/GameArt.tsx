import type { Suit } from '../types/cards';
import { isRed } from '../live/cards';
import { cn } from '../ui';
import { aceArt, fanCards, pips } from './cardArt';

export function Pip({ suit, className }: { suit: Suit; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn('forced-colors:fill-current', isRed(suit) ? 'fill-coral' : 'fill-felt', className)}>
      <path d={pips[suit]} />
    </svg>
  );
}

const suits = ['S', 'H', 'C', 'D'] as const;
export function SuitDivider() {
  return (
    <div className="flex items-center justify-center gap-2.5" aria-hidden>
      <span className="mr-2 h-px w-14 bg-sand-200" />
      {suits.map((suit) => <Pip key={suit} suit={suit} className="size-4" />)}
      <span className="ml-2 h-px w-14 bg-sand-200" />
    </div>
  );
}

function Sparks() {
  return (
    <g fill="currentColor">
      <path d="M29 34q0 12 11 13-11 1-11 14-1-13-11-14 10-1 11-13M207 13q0 10 9 11-9 1-9 11-1-10-9-11 8-1 9-11M221 172q0 9 8 10-8 1-8 10-1-9-8-10 7-1 8-10" />
      <circle cx="45" cy="29" r="2.6" />
      <circle cx="202" cy="195" r="2.3" />
      <circle cx="21" cy="166" r="2.5" />
    </g>
  );
}

function Ace({ suit, transform }: { suit: 'H' | 'S' | 'C'; transform: string }) {
  const isSpade = suit === 'S';
  return (
    <g transform={transform}>
      <rect width="111" height="157" y="7" rx="10" className="fill-grey-900/25" />
      <rect width="111" height="157" y="2.5" rx="10" className="fill-parchment-line" />
      <rect width="111" height="157" rx="10" className="fill-card-face stroke-grey-900/20" />
      <g className={suit === 'H' ? 'fill-coral' : 'fill-grey-900'}>
        {[0, 180].map((angle) => (
          <g key={angle} transform={`rotate(${angle} 55.5 78.5)`}>
            <path d={aceArt.rank} />
            <path d={pips[suit]} transform="translate(9.8 29) scale(.61)" />
            <path d={aceArt.border} className="fill-none stroke-parchment-line" strokeWidth="1.2" />
            <path d={pips.D} transform="translate(95 4) scale(.45)" className="fill-parchment-line" />
          </g>
        ))}
        <path d={pips[suit]} transform="translate(20 42.5) scale(3)" />
        {isSpade && (
          <>
            <path d={aceArt.inlay} className="fill-none stroke-gold" strokeWidth="1.3" />
            <path d={aceArt.star} className="fill-gold" />
          </>
        )}
      </g>
    </g>
  );
}

export function CardFan() {
  return (
    <svg viewBox="0 0 248 224" aria-hidden className="size-full overflow-visible">
      <Sparks />
      {fanCards.map(({ suit, x, y, angle }) => (
        <Ace key={suit} suit={suit} transform={`translate(${x} ${y}) rotate(${angle})`} />
      ))}
    </svg>
  );
}

export function ScorePad() {
  return (
    <svg viewBox="0 0 248 224" aria-hidden className="size-full overflow-visible">
      <Sparks />
      <g transform="rotate(-11 110 110)">
        <rect x="42" y="31" width="140" height="171" rx="9" className="fill-warn/20" />
        <rect x="39" y="24" width="140" height="172" rx="8" className="fill-felt" />
        <rect x="43" y="28" width="132" height="163" rx="5" className="fill-sand-200" />
        <rect x="43" y="25" width="132" height="162" rx="5" className="fill-card-face stroke-grey-900/15" />
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i} transform={`translate(${56 + i * 15} 34)`}>
            <circle r="3.4" className="fill-felt" />
            <rect x="-2" y="-16" width="4" height="17" rx="2" className="fill-grey-700" />
            <path d="M-.5-13v10" className="stroke-sand-300" strokeLinecap="round" />
          </g>
        ))}
        {suits.map((suit, i) => (
          <path
            key={suit}
            d={pips[suit]}
            transform={`translate(${59 + i * 28} 48) scale(.67)`}
            className={i % 2 ? 'fill-coral' : 'fill-felt'}
          />
        ))}
        <path d="M53 70h112M53 95h112M53 120h112M53 145h112M53 170h112M81 70v100m28-100v100m28-100v100" className="fill-none stroke-line-strong" strokeWidth="1.2" />
        <g fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="stroke-felt">
          <path d="m64 78 5-3-3 13m24-11 10-1-9 13m37-13c-7 1-12 14-5 13 6-1 6-9-3-5m27-7c6-5 12 0 5 6l-6 5h10" />
          <path d="m63 102 9-1-9 14m29-12 8-2-8 13m27-13 5 4-6 6m1-10h8M63 127q8-5 9 0t-7 10h7m20-11 6-2-2 13" />
          <path d="M62 155h3m2-4 4-2-2 12m23-11h8l-8 13" />
        </g>
        <ellipse cx="95" cy="108" rx="12" ry="10" className="fill-none stroke-coral" strokeWidth="2.8" transform="rotate(-10 95 108)" />
      </g>
      <g transform="translate(207 42) rotate(30)">
        <path d="M2 8h18v136l-9 22-9-22Z" className="fill-grey-900/15" />
        <rect x="0" y="0" width="18" height="24" rx="5" className="fill-coral" />
        <path d="M0 26h18v111l-9 24-9-24Z" className="fill-parchment-line" />
        <path d="M0 24h18v113l-5-3-7 3-6-3Z" className="fill-amber-500" />
        <path d="M0 24h6v113l-6-3Z" className="fill-amber-300" />
        <path d="M13 24h5v113l-5-3Z" className="fill-amber-700/50" />
        <rect x="-0.5" y="15" width="19" height="13" rx="1.5" className="fill-grey-700" />
        <path d="M0 18h18M0 25h18" className="stroke-sand-300" />
        <path d="M5.8 152q3.2-2 6.4 0L9 161Z" className="fill-grey-900" />
      </g>
    </svg>
  );
}
