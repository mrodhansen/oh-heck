import { cn } from '../cn';

export { cn };

type BtnKind = 'default' | 'primary' | 'ghost' | 'danger';
type BtnSize = 'md' | 'sm';

const btnBase =
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-btn border font-semibold leading-tight text-center motion-safe:transition-colors disabled:cursor-not-allowed disabled:opacity-50 motion-safe:enabled:active:translate-y-px';

const btnKind: Record<BtnKind, string> = {
  default: 'border-line-strong bg-surface text-grey-800 hover:border-accent hover:bg-surface-2',
  primary: 'border-accent bg-accent text-white shadow-card hover:border-accent-hover hover:bg-accent-hover',
  ghost: 'border-transparent bg-transparent text-accent hover:bg-mint hover:text-accent-hover',
  danger: 'border-danger bg-danger text-white hover:bg-banner-fg',
};

export type ButtonStyle = {
  kind?: BtnKind;
  size?: BtnSize;
  block?: boolean;
  className?: string;
};

export function btnClass(opts: ButtonStyle = {}): string {
  return cn(
    btnBase,
    btnKind[opts.kind ?? 'default'],
    opts.size === 'sm' ? 'min-h-10 px-3 py-1.5 text-btn-sm' : 'min-h-tap px-4 py-2.5 text-btn',
    opts.block && 'w-full h-12 phone-land:h-tap',
    opts.className,
  );
}

export const gutters = 'pl-gutter-left pr-gutter-right desktop:px-8';
export const pageFit =
  'mx-auto flex w-full min-h-0 min-w-0 flex-1 flex-col gap-3 desktop:gap-4 phone-land:gap-1.5';
export const pageFitHeader = 'min-w-0 shrink-0 px-1';
export const pageFitBody =
  'flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain scroll-py-1 p-1';
export const pageTitle =
  'font-display text-page leading-tight font-semibold tracking-tight text-grey-900 desktop:text-4xl phone-land:text-2xl';
export const lede = 'mt-1 text-lede leading-snug text-muted';
export const hint = 'text-hint leading-snug text-muted';
export const stack = 'flex min-w-0 flex-col gap-4 phone-land:gap-2.5';
export const stackSm = 'flex min-w-0 flex-col gap-2.5';
export const row = 'flex min-w-0 items-center gap-2.5';
export const grid2 = 'grid min-w-0 grid-cols-2 gap-2.5';
export const panel = 'min-w-0 rounded-card border border-line bg-surface shadow-card';
export const card = cn(panel, 'p-4 desktop:p-5 phone-land:p-3');
export const actionBar =
  'mt-auto flex min-w-0 shrink-0 items-center gap-2 px-1 pb-1';
export const textLink =
  'inline cursor-pointer font-semibold text-accent underline-offset-4 hover:underline';
export const selectionMark = 'forced-colors:underline forced-colors:decoration-2 forced-colors:underline-offset-2';
export const selectedChoice = cn('border-accent bg-mint shadow-inset-sel', selectionMark);

export const list =
  cn(panel, 'flex shrink-0 flex-col overflow-clip');
export const listItem =
  'flex min-w-0 items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0 focus-visible:-outline-offset-2';
export const listItemTitle =
  'mb-0.5 text-base font-650 text-grey-900';
export const listItemMeta = 'text-meta leading-snug text-muted';
export const listItemStatus = 'mt-1 text-label text-grey-600';

const bannerBase =
  'min-w-0 shrink-0 rounded-btn border px-3.5 py-2.5 text-lede wrap-anywhere phone-land:py-1.5';
export const banner =
  `${bannerBase} border-banner-border bg-banner text-banner-fg`;
export const bannerInfo =
  `${bannerBase} border-line bg-surface-2 text-grey-700`;
export const bannerOk =
  `${bannerBase} border-banner-ok-border bg-banner-ok text-banner-ok-fg`;
export const bannerWarn =
  `${bannerBase} border-banner-warn-border bg-banner-warn text-warn`;

export const iconBtn =
  'inline-flex size-tap shrink-0 cursor-pointer items-center justify-center rounded-btn border border-line bg-surface text-grey-800 shadow-card transition-colors hover:border-mint-line hover:bg-mint hover:text-accent disabled:cursor-not-allowed disabled:opacity-50';

export const tableScroll =
  'max-w-full overflow-x-auto overflow-y-hidden overscroll-x-contain bg-surface';

export const tvScreen = 'flex min-h-0 flex-1 flex-col overflow-hidden';
export const tvFit = 'relative min-h-0 min-w-0 flex-1 overflow-hidden';
export const tvFitInner = 'absolute top-1/2 left-1/2 w-max origin-center';
export const tvBody =
  'grid w-max grid-cols-tv items-stretch gap-3';
export const tvStandings = 'flex min-h-full flex-col';
export const tvStandingList = 'flex min-h-0 flex-1 flex-col gap-1.5';
export const tvStandingName =
  'min-w-0 flex-1 truncate text-xl font-650';
export const tvTable = 'overflow-visible';
export const tvPlace =
  'inline-flex size-9 shrink-0 items-center justify-center rounded-btn font-display text-md font-bold tabular-nums';

export function tvStandingRow(n: number): string {
  return cn(
    'flex min-h-0 flex-1 items-center gap-3 rounded-card px-3 py-2',
    n === 1
      ? 'bg-tv-first'
      : n === 2
        ? 'bg-tv-second'
        : n === 3
          ? 'bg-tv-third'
          : 'bg-sand-50',
  );
}

export const gameScreen =
  'flex min-h-0 min-w-0 flex-1 flex-col gap-3 phone-land:gap-1.5';
export const gameTopbar =
  'grid min-w-0 shrink-0 grid-cols-game-topbar items-center gap-2 px-1 desktop:mb-3';
export const gameTabs =
  '@container flex w-full min-w-0 items-stretch justify-center rounded-xl border border-line bg-sand-100 p-1';
const gameTab =
  'inline-flex min-h-9 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-1.5 text-meta leading-tight font-semibold transition-colors desktop:min-h-10 phone-land:min-h-8 @max-tile:gap-1 @max-tile:px-0.5 @max-tile:text-kicker';

export function gameTabClass(active: boolean): string {
  return cn(
    gameTab,
    active
      ? cn('bg-surface text-accent shadow-sm', selectionMark)
      : 'text-grey-600 hover:text-accent',
  );
}

export const phaseTitle =
  'shrink-0 font-display text-page font-semibold tracking-tight text-grey-900 max-small:text-2xl desktop:text-phase phone-land:text-xl';

export const playLayout =
  '@container-size/play mx-auto flex min-h-0 w-full max-w-game-md flex-1 flex-col gap-3 px-1 pt-2 desktop:gap-5 phone-land:gap-1.5 phone-land:pt-0 short-portrait:gap-2 short-portrait:pt-0';
export const turnLayout =
  'flex min-h-0 flex-1 flex-col gap-3 tablet:grid tablet:grid-cols-turn tablet:grid-rows-1 tablet:gap-5 desktop:gap-8 phone-land:grid phone-land:grid-cols-turn phone-land:grid-rows-1 phone-land:gap-3 portrait:short-play:gap-2';
export const panelScroll =
  '@container/page min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-1';
export const place =
  'inline-flex size-8 shrink-0 items-center justify-center rounded-full text-label font-bold tabular-nums';

export function placeTone(n: number): string {
  if (n === 1) return 'bg-place-gold text-place-gold-fg';
  if (n === 2) return 'bg-place-silver text-place-silver-fg';
  if (n === 3) return 'bg-place-bronze text-place-bronze-fg';
  return 'bg-sand-200 text-grey-800';
}

export const score = 'text-md font-650 tabular-nums';
export const scorePos = 'text-ok';
export const scoreNeg = 'text-danger';

export const statsGrid = 'grid min-w-0 grid-cols-2 gap-2.5 @lg:grid-cols-4 desktop:gap-4';
