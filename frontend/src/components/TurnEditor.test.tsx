import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createLocalGame } from '../offline/localEngine';
import { EditRoundModal } from './EditRoundModal';
import { TrickPicker } from './TrickPicker';
import { TurnEditor } from './TurnEditor';

const bidding = {
  phase: 'bidding' as const,
  players: [{ id: 'a', name: 'Alex' }, { id: 'b', name: 'Blair' }],
  activeId: 'b',
  locked: { a: 2 },
  value: 0,
  max: 2,
  forbidden: 0,
  ready: false,
  saving: false,
  blocked: true,
  forceBurn: false,
  onForceBurn: () => {},
  onChange: () => {},
  onSelect: () => {},
  onContinue: () => {},
};

function choice(html: string, label: string) {
  const button = html.match(new RegExp(`<button\\b[^>]*>${label}<`));
  if (!button) throw new Error(`Missing button: ${label}`);
  return button[0];
}

describe('Bid and trick entry', () => {
  it('requires the dealer to choose a legal bid when zero is forbidden', () => {
    const html = renderToStaticMarkup(<TurnEditor {...bidding} />);
    expect(choice(html, '0')).toContain('disabled=""');
    expect(choice(html, '0')).toContain('aria-pressed="false"');
    expect(choice(html, '1')).not.toContain('disabled=""');
    expect(choice(html, 'Continue')).toContain('disabled=""');
    expect(html).toContain('aria-label="Force burn"');
  });

  it('keeps zero available to other players and only offers force burn to the dealer', () => {
    const html = renderToStaticMarkup(<TurnEditor {...bidding} activeId="a" locked={{}} />);
    expect(choice(html, '0')).toContain('aria-pressed="true"');
    expect(choice(html, '0')).not.toContain('disabled=""');
    expect(choice(html, 'Continue')).not.toContain('disabled=""');
    expect(html).not.toContain('Force burn');
  });

  it('blocks confirmation if editing another bid made the dealer bid illegal', () => {
    const html = renderToStaticMarkup(
      <TurnEditor {...bidding} activeId={null} locked={{ a: 2, b: 0 }} ready />,
    );
    expect(choice(html, 'Confirm bids')).toContain('disabled=""');
    expect(html).toContain('Select a player to edit');
  });

  it('offers only zero when all tricks are already assigned', () => {
    const html = renderToStaticMarkup(
      <TrickPicker label="Tricks taken" max={0} value={0} disabled={false} onChange={() => {}} />,
    );
    expect(html.match(/<button\b/g)).toHaveLength(1);
    expect(choice(html, '0')).toContain('aria-pressed="true"');
    expect(choice(html, '0')).not.toContain('disabled=""');
  });

  it('locks every number during a save without losing the selected bid', () => {
    const html = renderToStaticMarkup(
      <TrickPicker label="Bid" max={7} value={5} disabled onChange={() => {}} />,
    );
    expect(html.match(/disabled=""/g)).toHaveLength(8);
    expect(choice(html, '5')).toContain('aria-pressed="true"');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  });
});

describe('Editing a round', () => {
  function editor(firstBid: number, firstTricks: number, dealerTricks: number) {
    const game = createLocalGame(['Alex', 'Blair']);
    const [first, dealer] = game.rounds[0].entries;
    first.bid = firstBid;
    first.tricksTaken = firstTricks;
    dealer.bid = 0;
    dealer.tricksTaken = dealerTricks;
    return renderToStaticMarkup(
      <EditRoundModal game={game} roundNumber={1} allowIncomplete onClose={() => {}} onSave={async () => {}} />,
    );
  }

  it('explains a forbidden dealer bid even when all tricks are assigned', () => {
    const html = editor(7, 5, 2);
    expect(html).toContain('Dealer can’t bid 0');
    expect(choice(html, 'Save round')).toContain('disabled=""');
  });

  it('blocks missing and excess tricks and enables saving when the counts balance', () => {
    const short = editor(2, 4, 2);
    const excess = editor(2, 4, 5);
    const valid = editor(2, 4, 3);
    expect(short).toContain('1 trick left');
    expect(excess).toContain('2 extra tricks');
    expect(choice(short, 'Save round')).toContain('disabled=""');
    expect(choice(excess, 'Save round')).toContain('disabled=""');
    expect(valid).toContain('Tricks 7/7');
    expect(choice(valid, 'Save round')).not.toContain('disabled=""');
  });
});
