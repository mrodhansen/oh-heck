import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DealerSeatList } from './DealerSeatList';

function renderSeats(disabled: boolean) {
  return renderToStaticMarkup(
    <DealerSeatList
      names={['Alex', 'Blair', 'Sam']}
      dealerIndex={1}
      onDealer={() => {}}
      onReorder={() => {}}
      disabled={disabled}
    />,
  );
}

describe('First dealer', () => {
  it('opens on the selected seat even when it is no longer last', () => {
    const html = renderSeats(false);
    const seats = html.match(/<input\b[^>]*>/g) ?? [];
    expect(seats).toHaveLength(3);
    for (const seat of seats) {
      expect(seat).toContain('type="radio"');
      expect(seat).toContain('name="dealer"');
    }
    expect(seats[1]).toContain('value="Blair"');
    expect(seats.filter((seat) => seat.includes('checked=""'))).toEqual([seats[1]]);
    expect(seats.filter((seat) => /autofocus/i.test(seat))).toEqual([seats[1]]);
  });

  it('locks both dealer selection and reordering while the game starts', () => {
    const html = renderSeats(true);
    expect(html.match(/<input\b[^>]*disabled=""/g)).toHaveLength(3);
    const handles = html.match(/<button\b[^>]*aria-label="Reorder [^"]+"[^>]*>/g) ?? [];
    expect(handles).toHaveLength(3);
    for (const handle of handles) {
      expect(handle).toContain('type="button"');
      expect(handle).toContain('disabled=""');
    }
  });
});
