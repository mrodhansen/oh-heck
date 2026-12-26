import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CloudOff, FileSpreadsheet, History, Trophy, Upload } from 'lucide-react';
import { onGameListChange, readGameShortcuts } from '../offline/gameList';
import { isOnline } from '../offline/sync';
import { CardFan, ScorePad, SuitDivider } from '../components/GameArt';
import { GameList } from '../components/GameList';
import { useOnline } from '../useOnline';
import { ActionTile, cn, pageFitBody, RetryNotice, SectionHeading } from '../ui';
import { usePageData } from './useSyncedData';

function ModeCard({ title, description, to, artwork, dark, offline }: {
  title: string;
  description: string;
  to: string;
  artwork: ReactNode;
  dark?: boolean;
  offline?: boolean;
}) {
  const className = cn(
    '@container group relative isolate flex min-h-39 w-full flex-col items-start justify-center gap-5 overflow-hidden rounded-3xl border p-4 text-left shadow-card',
    'small:min-h-41 small:p-5 md:min-h-54 md:gap-8 desktop:min-h-mode-card desktop:px-8 desktop:py-4',
    'short-portrait:min-h-30 short-portrait:gap-2 short-portrait:py-2 phone-land:min-h-land-mode-card phone-land:gap-2 phone-land:rounded-2xl phone-land:px-3 phone-land:py-2',
    dark ? 'border-felt bg-felt text-card-face' : 'border-parchment-line bg-parchment text-grey-900',
    offline ? 'cursor-not-allowed' : 'transition-shadow hover:shadow-lift',
  );
  const content = (
    <>
      <span
        className={cn(
          'pointer-events-none absolute inset-y-0 right-0 -z-10 flex w-5/12 items-center justify-center pr-2 small:w-9/20 md:w-1/2 md:pr-3 desktop:pr-4 phone-land:max-md:w-5/12',
          'phone-land:@max-tile:w-1/3 @max-tile-icon:top-auto @max-tile-icon:bottom-1 @max-tile-icon:h-13',
          dark ? 'text-gold' : 'text-amber-600',
          !offline && 'motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:-rotate-3 motion-safe:group-hover:scale-105',
        )}
      >
        {artwork}
      </span>
      <span className="flex flex-col gap-1.5">
        <span className="font-display text-2xl leading-tight font-semibold tracking-tight small:text-3xl desktop:text-4xl phone-land:text-2xl phone-land:max-tablet:text-xl">
          {title}
        </span>
        <span className={cn('text-label font-medium small:text-btn desktop:text-base phone-land:text-meta', dark ? 'text-mint' : 'text-grey-600')}>
          {offline ? 'Offline' : description}
        </span>
      </span>
      <span
        aria-hidden
        className={cn(
          'grid size-10 place-items-center rounded-full desktop:size-12 short-portrait:size-8 phone-land:size-9',
          dark ? 'bg-card-face text-felt' : 'bg-felt text-card-face',
        )}
      >
        {offline ? <CloudOff size={19} /> : (
          <ArrowRight className="size-5 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 desktop:size-6" />
        )}
      </span>
    </>
  );
  return offline ? (
    <button type="button" className={className} disabled>{content}</button>
  ) : <Link to={to} className={className}>{content}</Link>;
}

const loadShortcuts = () => readGameShortcuts(isOnline());

function GameShortcuts() {
  const { data, error, refresh } = usePageData(loadShortcuts, 'Could not load saved games');
  useEffect(() => onGameListChange(refresh), [refresh]);
  const games = data ?? [];
  const sideBySide = games.length > 1;
  return (
    <div className={cn(
      'grid min-w-0 shrink-0 gap-5 desktop:gap-6 phone-land:gap-4 phone-land:max-tablet:gap-2.5',
      sideBySide && 'desktop:grid-cols-3',
    )}>
      {error && <div className="col-span-full"><RetryNotice onRetry={refresh}>{error}</RetryNotice></div>}
      {games.length > 0 && (
        <section className={cn('flex min-w-0 flex-col gap-3 phone-land:gap-1.5', sideBySide && 'desktop:col-span-2')}>
          <SectionHeading>In progress</SectionHeading>
          <GameList games={games} from="home" />
        </section>
      )}
      <section className="flex min-w-0 flex-col gap-3">
        <div className="phone-land:hidden"><SectionHeading>Game tools</SectionHeading></div>
        <div className={cn(
          'grid flex-1 grid-cols-3 gap-2 small:gap-2.5',
          sideBySide ? 'desktop:grid-cols-1 desktop:gap-3' : 'desktop:gap-4',
        )}>
          <ActionTile title="Tournaments" tone="gold" icon={Trophy} to="/play/tournaments" />
          <ActionTile title="Import game" icon={Upload} to="/play/upload" />
          <ActionTile
            title="Scoresheet"
            icon={FileSpreadsheet}
            tone="red"
            href={`${import.meta.env.BASE_URL}oh-heck-scoresheet.xlsx`}
            download="Oh Heck Scoresheet.xlsx"
          />
        </div>
      </section>
    </div>
  );
}

export function PlayModePage() {
  const online = useOnline();
  return (
    <div className={cn(pageFitBody, 'gap-5 desktop:gap-7 phone-land:gap-2')}>
      <section className="flex shrink-0 flex-col gap-3 desktop:gap-4 phone-land:gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-display text-page leading-tight font-semibold tracking-tight desktop:text-4xl phone-land:text-2xl">Start a game</h1>
          <Link
            to="/play/single"
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-btn px-2.5 text-meta font-semibold text-accent hover:bg-mint desktop:text-btn"
          >
            <History size={18} aria-hidden />
            History
          </Link>
        </div>
        <div className="grid gap-3 md:grid-cols-2 md:gap-5 desktop:gap-6 phone-land:grid-cols-2 phone-land:gap-3">
          <ModeCard
            title="Play online"
            description="Host or join"
            to="/play/live"
            dark
            offline={!online}
            artwork={<CardFan />}
          />
          <ModeCard
            title="Keep score"
            description="In-person games"
            to="/new"
            artwork={<ScorePad />}
          />
        </div>
      </section>
      <GameShortcuts />
      <div className="mb-4 desktop:mt-6 short:hidden"><SuitDivider /></div>
    </div>
  );
}
