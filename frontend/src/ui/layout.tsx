import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, CheckCircle2, ChevronDown, CircleAlert, Info, LoaderCircle, TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { Button, IconButton } from './controls';
import {
  banner, bannerInfo, bannerOk, bannerWarn, card, cn, iconBtn, lede,
  pageFit, pageFitBody, pageFitHeader, pageTitle, panel, place, placeTone, stack,
} from './styles';

type HeaderProps = {
  title: string;
  back?: string | (() => void);
  subtitle?: ReactNode;
  actions?: ReactNode;
};

export function BackButton({ back }: { back: string | (() => void) }) {
  return typeof back === 'string' ? (
    <Link className={iconBtn} to={back} aria-label="Back" title="Back">
      <ArrowLeft size={20} aria-hidden />
    </Link>
  ) : <IconButton label="Back" icon={ArrowLeft} onClick={back} />;
}

export function PageHeader({ title, back, subtitle, actions }: HeaderProps) {
  return (
    <header className={cn(pageFitHeader, '@container/header flex items-center gap-3 max-small:gap-2 desktop:gap-4')}>
      {back && <BackButton back={back} />}
      <div className="min-w-0 flex-1">
        <h1 className={cn(pageTitle, 'truncate max-small:text-2xl')} title={title}>{title}</h1>
        {subtitle && <p className={cn(lede, 'wrap-anywhere')}>{subtitle}</p>}
      </div>
      {actions}
    </header>
  );
}

const pageWidth = {
  narrow: 'max-w-lg',
  medium: 'max-w-2xl',
  wide: 'max-w-4xl',
  full: 'max-w-full',
};

export function Page({
  width = 'medium', children, toolbar, footer, error, bodyKey, ...header
}: HeaderProps & {
  width?: keyof typeof pageWidth;
  children: ReactNode;
  toolbar?: ReactNode;
  footer?: ReactNode;
  error?: string | null;
  bodyKey?: string;
}) {
  return (
    <div className={cn(pageFit, pageWidth[width])}>
      <PageHeader {...header} />
      {toolbar}
      {error && <Notice>{error}</Notice>}
      <div
        key={bodyKey}
        className={cn(pageFitBody, stack, '@container/page focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent')}
        tabIndex={0}
        role="region"
        aria-label={header.title}
      >
        {children}
      </div>
      {footer}
    </div>
  );
}

export function SectionHeading({ children, action, icon: Icon }: {
  children: ReactNode;
  action?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1', !!action && '@container/heading')}>
      <h2 className="flex min-w-0 items-center gap-2 font-display text-section font-semibold tracking-tight wrap-anywhere desktop:text-2xl phone-land:text-lg">
        {Icon && <Icon size={21} strokeWidth={1.8} className={cn('shrink-0 text-accent', !!action && '@max-3xs/heading:hidden')} aria-hidden />}
        {children}
      </h2>
      {action}
    </div>
  );
}

export function Panel({ children, title, icon, action, className }: {
  children: ReactNode;
  title?: string;
  icon?: LucideIcon;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn(card, stack, 'shrink-0', className)}>
      {title && <SectionHeading icon={icon} action={action}>{title}</SectionHeading>}
      {children}
    </section>
  );
}

export function Disclosure({ title, icon: Icon, children }: {
  title: string;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  return (
    <details className={cn(panel, 'group shrink-0 px-4')}>
      <summary className="flex min-h-13 cursor-pointer list-none items-center gap-2 text-btn font-semibold text-grey-700">
        {Icon && <Icon size={19} aria-hidden />}
        {title}
        <ChevronDown size={18} className="ml-auto shrink-0 group-open:rotate-180" aria-hidden />
      </summary>
      <div className="flex flex-col gap-3 border-t border-line py-3">{children}</div>
    </details>
  );
}

const messages = {
  error: [banner, CircleAlert],
  success: [bannerOk, CheckCircle2],
  warning: [bannerWarn, TriangleAlert],
  info: [bannerInfo, Info],
} as const;

function revealNotice(element: HTMLDivElement | null) {
  element?.scrollIntoView({ block: 'nearest' });
}

export function Notice({ tone = 'error', children, action, reveal }: {
  tone?: keyof typeof messages;
  children: ReactNode;
  action?: ReactNode;
  reveal?: boolean;
}) {
  const [className, Icon] = messages[tone];
  return (
    <div
      ref={reveal ? revealNotice : undefined}
      className={cn(className, 'flex items-center gap-2.5')}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      <Icon size={18} className="shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

export function RetryNotice({ children, onRetry }: { children: ReactNode; onRetry: () => void }) {
  return (
    <Notice action={<Button size="sm" onClick={onRetry}>Retry</Button>}>
      {children}
    </Notice>
  );
}

export function ReloadNotice({ children }: { children: ReactNode }) {
  return (
    <Notice action={<Button size="sm" onClick={() => window.location.reload()}>Reload</Button>}>
      {children}
    </Notice>
  );
}

export function EmptyState({ icon: Icon, children, action }: {
  icon: LucideIcon;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={cn(panel, 'flex shrink-0 flex-col items-center gap-3 px-6 py-10 text-center text-btn text-muted phone-land:py-4')}>
      <Icon size={28} strokeWidth={1.6} aria-hidden />
      <p>{children}</p>
      {action}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-6 text-meta text-muted">
      <LoaderCircle size={18} aria-hidden className="animate-spin motion-reduce:animate-none" />
      {label}
    </div>
  );
}

const INITIAL_LOAD_TIMEOUT_MS = 15_000;

export function PageLoading({ label, onRetry }: { label?: string; onRetry?: () => void }) {
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    if (delayed) return;
    const timer = window.setTimeout(() => setDelayed(true), INITIAL_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [delayed]);

  if (!delayed) return <Loading label={label} />;
  const message = 'Still waiting for the server. Check your connection.';
  if (!onRetry) return <ReloadNotice>{message}</ReloadNotice>;
  return (
    <RetryNotice onRetry={() => {
      setDelayed(false);
      onRetry();
    }}>
      {message}
    </RetryNotice>
  );
}

export function Metric({ label, value, icon: Icon }: {
  label: string;
  value: string | number;
  icon?: LucideIcon;
}) {
  return (
    <div className={cn(panel, '@container p-3 desktop:p-4 phone-land:py-2')}>
      <div className="flex items-center justify-between gap-1 text-label font-medium text-muted">
        {label}
        {Icon && <Icon className="shrink-0 text-accent @max-tile-label:hidden" size={18} aria-hidden />}
      </div>
      <div className="mt-1 font-display text-2xl font-semibold tracking-tight wrap-anywhere tabular-nums text-grey-900 desktop:text-3xl phone-land:text-xl">
        {value}
      </div>
    </div>
  );
}

export function PlaceBadge({ rank }: { rank: number }) {
  return <span className={cn(place, placeTone(rank))}>{rank}</span>;
}

export function StatusBadge({ children, tone = 'default' }: {
  children: ReactNode;
  tone?: 'default' | 'warning';
}) {
  return (
    <span className={cn(
      'shrink-0 rounded-lg px-2.5 py-1.5 text-kicker font-650 tabular-nums',
      tone === 'warning' ? 'bg-parchment text-warn' : 'bg-mint text-accent-hover',
    )}>
      {children}
    </span>
  );
}
