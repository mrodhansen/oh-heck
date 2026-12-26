import { BookOpen, ChartNoAxesColumn, Spade, UserRound, type LucideIcon } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../useAuth';
import { cn, gutters, selectionMark } from '../ui';

function Brand() {
  return (
    <Link to="/" aria-label="Oh Heck home" className="inline-flex shrink-0 items-center gap-1.5 rounded-btn text-felt tablet:gap-2.5">
      <svg className="size-8 md:size-11 md:phone-land:size-8 @max-nav:size-6" viewBox="-2.5 -1 50 50" aria-hidden>
        <g transform="rotate(-18 18 25)">
          <rect x="3" y="6" width="26" height="35" rx="4.5" fill="currentColor" />
          <path d="M10 11 7 15l3 4 3-4z" className="fill-card-face" />
        </g>
        <g transform="rotate(13 30 25)">
          <rect x="16" y="6" width="26" height="35" rx="4.5" className="fill-card-face" stroke="currentColor" strokeWidth="2.6" />
          <path d="M29 31C26 28 21 24 21 20a4.4 4.4 0 0 1 8-2.6A4.4 4.4 0 0 1 37 20c0 4-5 8-8 11Z" className="fill-coral" />
        </g>
      </svg>
      <span className="font-display text-xl leading-none font-bold tracking-tight tablet:text-2xl md:text-3xl phone-land:tablet:text-2xl @max-nav:text-lg">
        Oh Heck
      </span>
    </Link>
  );
}

function NavigationLink({ to, label, icon: Icon, accountName }: {
  to: string;
  label: string;
  icon: LucideIcon;
  accountName?: string;
}) {
  const { pathname } = useLocation();
  const active = to === '/'
    ? pathname === '/' || pathname.startsWith('/play/') || pathname === '/new'
    : pathname === to || pathname.startsWith(`${to}/`);
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'inline-flex min-h-tap min-w-tap flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-micro font-650 transition-colors @nav:min-w-12 @nav:text-kicker @lg:flex-row @lg:gap-1.5 @lg:px-2 @lg:text-meta @2xl:gap-2 @2xl:px-4 @2xl:text-btn phone-land:py-0.5 phone-land:@lg:px-2 phone-land:@lg:text-meta',
        active ? cn('bg-mint text-accent-hover', selectionMark) : 'text-grey-600 hover:bg-sand-100 hover:text-accent-hover',
      )}
    >
      <Icon size={19} strokeWidth={2} className={cn('shrink-0', active && to === '/' && 'fill-current')} aria-hidden />
      {accountName ? (
        <>
          <span className="@lg:sr-only">{label}</span>
          <span className="hidden max-w-20 truncate @lg:block @2xl:max-w-28" title={accountName}>{accountName}</span>
        </>
      ) : label}
    </Link>
  );
}

export function AppHeader() {
  const { user } = useAuth();
  return (
    <header className="shrink-0 border-b border-line bg-card-face pt-safe-top">
      <div className={cn(gutters, 'mx-auto w-full max-w-desktop')}>
        <div className="@container flex h-16 items-center justify-between gap-1 tablet:h-20 desktop:h-22 phone-land:h-13">
          <Brand />
          <nav className="flex min-w-0 items-center @nav:gap-0.5 @2xl:gap-2" aria-label="Main">
            <NavigationLink to="/" label="Play" icon={Spade} />
            <NavigationLink to="/stats" label="Stats" icon={ChartNoAxesColumn} />
            <NavigationLink to="/rules" label="Rules" icon={BookOpen} />
            <span aria-hidden className="mx-1 hidden h-6 border-l border-line @lg:block" />
            <NavigationLink to="/account" label="Account" icon={UserRound} accountName={user?.firstName} />
          </nav>
        </div>
      </div>
    </header>
  );
}
