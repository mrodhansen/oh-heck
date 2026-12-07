import { describe, expect, it } from 'vitest';
import {
  computeTvFit,
  measureTvNaturalSize,
  sameTvFit,
  type MeasurableTvElement,
} from './TvFit';

function makeTvElement(opts: {
  initialClasses?: string[];
  initialWidth?: string;
  naturalW?: number;
  naturalH?: number;
  wideMaxContentW?: number;
}): MeasurableTvElement {
  const classes = new Set(opts.initialClasses ?? []);
  const style = { width: opts.initialWidth ?? '' };
  const naturalW = opts.naturalW ?? 978;
  const naturalH = opts.naturalH ?? 528;
  const wideMaxContentW = opts.wideMaxContentW ?? 1_000_306;

  const currentWidth = () => {
    // Reproduces Blink's intrinsic max-content width explosion when is-wide
    // (width: 100%; table-layout: fixed inside 1fr) is active with width: max-content.
    if (classes.has('is-wide') && style.width === 'max-content') {
      return wideMaxContentW;
    }
    return naturalW;
  };

  return {
    classList: {
      contains: (token) => classes.has(token),
      add: (token) => {
        classes.add(token);
      },
      remove: (token) => {
        classes.delete(token);
      },
    },
    style,
    get scrollWidth() {
      return currentWidth();
    },
    get offsetWidth() {
      return currentWidth();
    },
    get scrollHeight() {
      return naturalH;
    },
    get offsetHeight() {
      return naturalH;
    },
  };
}

describe('measureTvNaturalSize', () => {
  it('removes is-wide before measuring max-content so full-screen updates do not shrink to ~0', () => {
    const el = makeTvElement({
      initialClasses: ['tv-fit-inner', 'is-wide'],
      initialWidth: '1020.9px',
      naturalW: 978,
      naturalH: 528,
    });

    const { naturalW, naturalH } = measureTvNaturalSize(el);

    expect(naturalW).toBe(978);
    expect(naturalH).toBe(528);

    const fit = computeTvFit(naturalW, naturalH, 1920, 993);
    expect(fit).not.toBeNull();
    expect(fit!.scale).toBeCloseTo(993 / 528, 3);
    expect(fit!.widthPx).toBeCloseTo(1920 / (993 / 528), 1);
  });

  it('restores is-wide and inline style.width so unchanged fit does not leave width blank', () => {
    const el = makeTvElement({
      initialClasses: ['tv-fit-inner', 'is-wide'],
      initialWidth: '1020.9px',
    });

    measureTvNaturalSize(el);

    expect(el.classList.contains('is-wide')).toBe(true);
    expect(el.style.width).toBe('1020.9px');
  });

  it('does not add is-wide when measuring an unwidened element', () => {
    const el = makeTvElement({
      initialClasses: ['tv-fit-inner'],
      initialWidth: 'max-content',
    });

    const { naturalW, naturalH } = measureTvNaturalSize(el);

    expect(naturalW).toBe(978);
    expect(naturalH).toBe(528);
    expect(el.classList.contains('is-wide')).toBe(false);
    expect(el.style.width).toBe('max-content');
  });
});

describe('computeTvFit', () => {
  it('widens to fill remaining horizontal space on full-screen landscape viewports', () => {
    const fit = computeTvFit(978, 528, 1920, 993);
    expect(fit).toEqual({
      scale: 993 / 528,
      widthPx: 1920 / (993 / 528),
    });
  });

  it('scales by width without widening on narrow viewports', () => {
    const fit = computeTvFit(978, 528, 600, 900);
    expect(fit).toEqual({
      scale: 600 / 978,
      widthPx: null,
    });
  });

  it('returns null when viewport or natural dimensions are zero', () => {
    expect(computeTvFit(978, 528, 0, 900)).toBeNull();
    expect(computeTvFit(978, 528, 1920, 0)).toBeNull();
    expect(computeTvFit(0, 528, 1920, 993)).toBeNull();
    expect(computeTvFit(978, 0, 1920, 993)).toBeNull();
  });
});

describe('sameTvFit', () => {
  it('treats sub-threshold jitter as identical', () => {
    expect(
      sameTvFit(
        { scale: 1.8806, widthPx: 1020.9 },
        { scale: 1.881, widthPx: 1021.4 },
      ),
    ).toBe(true);
    expect(
      sameTvFit({ scale: 0.613, widthPx: null }, { scale: 0.614, widthPx: null }),
    ).toBe(true);
  });

  it('detects height-driven scale changes and wide/narrow transitions', () => {
    const before = computeTvFit(978, 528, 1920, 993)!;
    const afterScore = computeTvFit(978, 546, 1920, 993)!;
    expect(sameTvFit(before, afterScore)).toBe(false);
    expect(
      sameTvFit(
        { scale: 1.0, widthPx: 1000 },
        { scale: 1.0, widthPx: null },
      ),
    ).toBe(false);
    expect(sameTvFit(null, before)).toBe(false);
  });
});
