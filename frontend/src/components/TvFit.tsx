import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn, tvFit, tvFitInner } from '../ui';

type Props = {
  layoutKey: string;
  children: ReactNode;
};

export type Fit = {
  scale: number;
  widthPx: number | null;
};

export type MeasurableTvElement = {
  classList: {
    contains(token: string): boolean;
    add(token: string): void;
    remove(token: string): void;
  };
  style: {
    width: string;
  };
  scrollWidth: number;
  offsetWidth: number;
  scrollHeight: number;
  offsetHeight: number;
};

export function measureTvNaturalSize(inner: MeasurableTvElement): {
  naturalW: number;
  naturalH: number;
} {
  const wasWide = inner.classList.contains('is-wide');
  const prevWidth = inner.style.width;
  if (wasWide) inner.classList.remove('is-wide');
  inner.style.width = 'max-content';
  const naturalW = Math.max(inner.scrollWidth, inner.offsetWidth);
  const naturalH = Math.max(inner.scrollHeight, inner.offsetHeight);
  if (wasWide) inner.classList.add('is-wide');
  inner.style.width = prevWidth;
  return { naturalW, naturalH };
}

export function computeTvFit(
  naturalW: number,
  naturalH: number,
  availW: number,
  availH: number,
): Fit | null {
  if (availW <= 0 || availH <= 0 || naturalW <= 0 || naturalH <= 0) {
    return null;
  }
  const scaleH = availH / naturalH;
  return naturalW * scaleH <= availW + 1
    ? { scale: scaleH, widthPx: availW / scaleH }
    : { scale: availW / naturalW, widthPx: null };
}

export function sameTvFit(prev: Fit | null, next: Fit): boolean {
  if (!prev) return false;
  if (Math.abs(prev.scale - next.scale) >= 0.002) return false;
  if (prev.widthPx == null && next.widthPx == null) return true;
  return (
    prev.widthPx != null &&
    next.widthPx != null &&
    Math.abs(prev.widthPx - next.widthPx) < 1
  );
}

export function TvFit({ layoutKey, children }: Props) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<Fit | null>(null);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;

    const apply = () => {
      const { naturalW, naturalH } = measureTvNaturalSize(inner);
      const next = computeTvFit(
        naturalW,
        naturalH,
        outer.clientWidth,
        outer.clientHeight,
      );
      if (!next) return;
      setFit((prev) => (sameTvFit(prev, next) ? prev : next));
    };

    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(outer);
    document.fonts.addEventListener('loadingdone', apply);
    window.addEventListener('resize', apply);
    window.addEventListener('orientationchange', apply);
    return () => {
      ro.disconnect();
      document.fonts.removeEventListener('loadingdone', apply);
      window.removeEventListener('resize', apply);
      window.removeEventListener('orientationchange', apply);
    };
  }, [layoutKey]);

  return (
    <div ref={outerRef} className={tvFit}>
      <div
        ref={innerRef}
        className={cn('tv-fit-inner', tvFitInner, fit?.widthPx != null && 'is-wide')}
        style={{
          width: fit?.widthPx != null ? `${fit.widthPx}px` : 'max-content',
          transform: `translate(-50%, -50%) scale(${fit?.scale ?? 1})`,
          visibility: fit == null ? 'hidden' : 'visible',
        }}
      >
        {children}
      </div>
    </div>
  );
}
