import { Calculator, Layers, MessageCircle, Spade } from 'lucide-react';
import { getHandSize, scoreRound, TOTAL_ROUNDS } from '../offline/rules';
import { cn, Disclosure, hint, Page, Panel, score, scoreNeg, scorePos } from '../ui';

const hands = Array.from({ length: TOTAL_ROUNDS }, (_, i) => getHandSize(i + 1));
const examples = [
  { bid: 2, tricks: 2 },
  { bid: 0, tricks: 0 },
  { bid: 1, tricks: 2 },
  { bid: 3, tricks: 1 },
];

export function RulesPage() {
  return (
    <Page title="How to play" width="full" subtitle="2–7 players · 52 cards · About 45 minutes">
      <div className="@container flex shrink-0 flex-col gap-4 text-btn leading-relaxed text-grey-700 desktop:gap-5 desktop:text-base">
        <p className="rounded-card bg-felt px-5 py-4 text-card-face desktop:px-6 phone-land:py-2.5">
          Bid how many tricks you’ll win, then take <strong>exactly that many</strong>.
          The highest score after {TOTAL_ROUNDS} rounds wins.
        </p>
        <div className="grid gap-4 @xl:grid-cols-2 desktop:gap-5">
          <Panel title="1. Deal" icon={Layers}>
            <p>
              Shuffle and deal face down, one card at a time. Start with seven cards each.
              Pass the deal to the left each round.
            </p>
            <div>
              <p className={hint}>Cards per player, by round</p>
              <ol className="mt-2 flex gap-0.5 small:gap-1">
                {hands.map((size, i) => (
                  <li
                    key={i}
                    className={cn(
                      'flex h-8 min-w-0 flex-1 items-center justify-center rounded-md text-label font-semibold tabular-nums',
                      size === 1 ? 'bg-accent text-white' : 'bg-surface-2 text-grey-800',
                    )}
                  >
                    <span className="sr-only">Round {i + 1}: </span>{size}
                  </li>
                ))}
              </ol>
            </div>
            <p>Turn over the next card. Its suit is <strong>trump</strong> for this round.</p>
          </Panel>
          <Panel title="2. Bid" icon={MessageCircle}>
            <p>
              A trick is one card from each player. Starting to the dealer’s left,
              everyone bids from zero up to the number of cards in their hand.
            </p>
            <p>
              <strong>The dealer bids last.</strong> Their bid can’t make the total equal
              the number of tricks in the round.
            </p>
            <p className="rounded-btn bg-parchment px-3 py-2.5 text-meta text-grey-800">
              With 7 cards each and 6 already bid, the dealer can bid 0 or 2–7.
            </p>
          </Panel>
          <Panel title="3. Play" icon={Spade}>
            <p>
              The player to the dealer’s left leads any card. Play continues to the left.
              <strong> Follow the suit led</strong> if you can. Otherwise, play any card.
            </p>
            <p>
              The highest trump wins. If nobody plays trump, the highest card of the
              suit led wins. Aces are high and twos are low.
            </p>
            <p>The winner leads the next trick. Keep playing until everyone’s hand is empty.</p>
          </Panel>
          <Panel title="4. Score" icon={Calculator}>
            <p>
              <strong>Exact bid:</strong> earn 5 points plus 1 per trick.<br />
              <strong>Missed bid:</strong> lose 1 point for each trick over or under.
            </p>
            <table className="w-full text-center text-meta tabular-nums">
              <caption className="sr-only">Scoring examples</caption>
              <thead className="text-muted">
                <tr><th>Bid</th><th>Tricks won</th><th>Points</th></tr>
              </thead>
              <tbody>
                {examples.map(({ bid, tricks }) => {
                  const points = scoreRound(bid, tricks);
                  return (
                    <tr key={bid} className="border-t border-line">
                      <td className="py-1.5">{bid}</td>
                      <td>{tricks}</td>
                      <td className={cn(score, points > 0 ? scorePos : scoreNeg)}>
                        {points > 0 && '+'}{points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>
        </div>
        <Disclosure title="Example round">
          <p>
            Dana deals three cards each. Hearts are trump. Alex bids 1, Blair 0 and Casey 1.
            Dana can’t bid 1 because that would make 3, so she bids 0.
          </p>
          <p>
            Alex leads the queen of diamonds. Blair and Dana follow with lower diamonds.
            Casey has no diamonds and plays the ace of hearts. Casey wins and leads next.
          </p>
          <p>
            Alex wins one trick (+6), Blair and Dana win none (+5 each), and Casey wins two (−1).
          </p>
        </Disclosure>
        <Disclosure title="Scorekeeping and ties">
          <p>The tricks won must add up to the number of cards dealt to each player.</p>
          <p>
            Mark a force burn (FB) if the dealer wanted the forbidden bid.
            This is optional and has no effect on points.
          </p>
          <p>Tied players share a place. If two players tie for second, the next player is fourth.</p>
        </Disclosure>
      </div>
    </Page>
  );
}
