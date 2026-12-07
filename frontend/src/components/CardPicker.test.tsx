import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CardPicker } from './CardPicker';

function buttonsInGroup(html: string, label: 'Rank' | 'Suit'): string[] {
  const match = html.match(
    new RegExp(`aria-label="${label}"[^>]*>(.*?)</div>`),
  );
  if (!match) {
    throw new Error(`Missing ${label} radiogroup`);
  }
  return [...match[1]!.matchAll(/<button\b[^>]*>.*?<\/button>/g)].map(
    (m) => m[0],
  );
}

describe('CardPicker', () => {
  it('renders rank choices before suit choices and disables suits until a rank is picked', () => {
    const html = renderToStaticMarkup(
      <CardPicker
        selectedRank={null}
        selectedSuit={null}
        usedKeys={new Set()}
        onSelectRank={() => {}}
        onSelectSuit={() => {}}
      />,
    );

    expect(html.indexOf('aria-label="Rank"')).toBeLessThan(
      html.indexOf('aria-label="Suit"'),
    );

    const rankButtons = buttonsInGroup(html, 'Rank');
    const suitButtons = buttonsInGroup(html, 'Suit');
    expect(rankButtons).toHaveLength(13);
    expect(suitButtons).toHaveLength(4);
    expect(rankButtons.every((b) => !b.includes('disabled=""'))).toBe(true);
    expect(suitButtons.every((b) => b.includes('disabled=""'))).toBe(true);
  });

  it('enables only unused suits for the selected rank and shows the rank on each suit button', () => {
    const html = renderToStaticMarkup(
      <CardPicker
        selectedRank="A"
        selectedSuit={null}
        usedKeys={new Set(['AH', 'AS'])}
        onSelectRank={() => {}}
        onSelectSuit={() => {}}
      />,
    );

    const suitButtons = buttonsInGroup(html, 'Suit');
    // SUITS order is C, D, H, S
    expect(suitButtons[0]).not.toContain('disabled=""');
    expect(suitButtons[1]).not.toContain('disabled=""');
    expect(suitButtons[2]).toContain('disabled=""');
    expect(suitButtons[3]).toContain('disabled=""');
    expect(suitButtons.every((b) => b.includes('>A<'))).toBe(true);
  });

  it('disables a rank once all four of its suits have been used', () => {
    const html = renderToStaticMarkup(
      <CardPicker
        selectedRank={null}
        selectedSuit={null}
        usedKeys={new Set(['KC', 'KD', 'KH', 'KS'])}
        onSelectRank={() => {}}
        onSelectSuit={() => {}}
      />,
    );

    const rankButtons = buttonsInGroup(html, 'Rank');
    const kingButton = rankButtons.find((b) => b.includes('>K<'));
    const aceButton = rankButtons.find((b) => b.includes('>A<'));
    expect(kingButton).toContain('disabled=""');
    expect(aceButton).not.toContain('disabled=""');
  });
});
