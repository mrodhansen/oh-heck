import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Award, CalendarDays, ChartNoAxesColumn, ChevronDown, ChevronUp,
  Flame, History, Layers, Search, Sparkles, Trophy, UsersRound,
} from 'lucide-react';
import { api, type StatsGame, type StatsLeader, type StatsPlayer, type StatsResponse } from '../api';
import { gameLabel } from '../components/gameLabel';
import { usePageData } from './useSyncedData';
import {
  Button, ButtonLink, cn, Dialog, EmptyState, grid2, hint, IconButton,
  list, ListAction, listItemMeta, listItemTitle, Metric, Notice, Page, PageLoading,
  Panel, PlaceBadge, RetryNotice, row, SectionHeading, SegmentedControl, Select, stack,
  statsGrid, Switch, TextField,
} from '../ui';
import { emptyGameSearch, filterStatsGames, savedGameSearch, type GameSearch } from './statsGamesFilter';
import { filterStatsPlayers } from './statsPlayersFilter';
import { paginate } from './statsPaginate';
import { statsView } from './statsView';
import {
  dayEndMs, dayStartMs, playersForRange, playersForWindow, rankBestPlayers,
  type LastNGames, type TopRange,
} from './bestPlayers';

const tabs = [
  { value: 'overview', label: 'Overview', icon: ChartNoAxesColumn },
  { value: 'games', label: 'Games', icon: History },
  { value: 'players', label: 'Players', icon: UsersRound },
] as const;
type Tab = typeof tabs[number]['value'];

const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const percent = (value: number | null) => value === null ? '—' : `${value}%`;
const playerKey = (player: StatsPlayer) => player.key ?? player.name;

export default function StatsPage() {
  const location = useLocation();
  const { data, error, refresh } = usePageData(api.getStats, 'Could not load stats');
  const [saved] = useState(() => savedGameSearch(location.state));
  const [tab, setTab] = useState<Tab>(saved ? 'games' : 'overview');
  const [showAll, setShowAll] = useState(saved?.showAll ?? false);
  const [search, setSearch] = useState(saved?.search ?? emptyGameSearch);
  const stats = useMemo(() => data && statsView(data, showAll), [data, showAll]);

  return (
    <Page
      title="Stats"
      width="full"
      bodyKey={`${tab}-${showAll}`}
      actions={
        <div className="flex items-center gap-3 tablet:gap-6">
          {data?.allPlayers && (
            <Switch label="All players" checked={showAll} onChange={(checked) => {
              setShowAll(checked);
              setSearch({ ...search, page: 1 });
            }} />
          )}
          <ButtonLink to="/stats/chat" size="sm" aria-label="Ask AI">
            <Sparkles size={17} aria-hidden /><span className="max-small:hidden">Ask AI</span>
          </ButtonLink>
        </div>
      }
      toolbar={
        <div className="shrink-0 px-1">
          <SegmentedControl
            className="max-w-xl"
            label="Stats view"
            options={tabs}
            value={tab}
            onChange={setTab}
          />
        </div>
      }
    >
      {error && <RetryNotice onRetry={refresh}>{error}</RetryNotice>}
      {!stats && !error && <PageLoading label="Loading stats…" onRetry={refresh} />}
      {stats && (
        <div className={cn(stack, '@container shrink-0')}>
          {tab === 'overview' && <Overview stats={stats} showAll={showAll} />}
          {tab === 'games' && <Games games={stats.games} search={search} onChange={setSearch} showAll={showAll} />}
          {tab === 'players' && <Players players={stats.players} showAll={showAll} />}
        </div>
      )}
    </Page>
  );
}

function NoPlayers({ showAll }: { showAll: boolean }) {
  return (
    <EmptyState icon={UsersRound}>
      {showAll ? 'No completed games yet.' : 'Claim a completed game to appear here.'}
    </EmptyState>
  );
}

function Overview({ stats, showAll }: { stats: StatsResponse; showAll: boolean }) {
  const { overview, players, games } = stats;
  const { leaders } = overview;
  return (
    <>
      <div className={statsGrid}>
        <Metric label="Games" value={overview.completedGames} icon={Trophy} />
        <Metric label="Players" value={overview.uniquePlayers} icon={UsersRound} />
        <Metric label="Rounds" value={overview.totalRoundsPlayed} icon={Layers} />
        <Metric label="Force burns" value={overview.totalForceBurns} icon={Flame} />
      </div>
      {players.length === 0 ? <NoPlayers showAll={showAll} /> : (
        <div className="grid min-w-0 items-start gap-4 @2xl:grid-cols-2">
          <TopPlayers players={players} games={games} />
          <Panel title="Leaders" icon={Award}>
            <dl>
              <Leader label="Most wins" leader={leaders.mostWins} />
              <Leader label="Best average" leader={leaders.highestAvg} />
              <Leader label="Highest score" leader={leaders.bestSingleGame} />
              <Leader label="Lowest score" leader={leaders.worstSingleGame} />
              <Leader label="Bid accuracy" leader={leaders.bestBidAccuracy} />
              <Leader label="Best round" leader={leaders.biggestRound} />
              <Leader label="Most podiums" leader={leaders.mostPodiums} />
              <Leader label="Most force burns" leader={leaders.mostForceBurns} />
              <Leader label="Perfect games" leader={leaders.perfectGames} />
              <Leader label="Biggest win margin" leader={leaders.biggestMargin} />
            </dl>
          </Panel>
        </div>
      )}
    </>
  );
}

function Leader({ label, leader }: { label: string; leader: StatsLeader }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 border-b border-line py-2.5 text-meta first:pt-0 last:border-b-0 last:pb-0 desktop:text-btn">
      <dt className="text-muted">{label}</dt>
      <dd className="flex min-w-0 items-baseline justify-end gap-2 text-right font-650">
        {leader ? (
          <>
            <span className="min-w-0 truncate" title={leader.name}>{leader.name}</span>
            <span className="shrink-0 text-accent tabular-nums">{leader.value}</span>
          </>
        ) : '—'}
      </dd>
    </div>
  );
}

type Dates = { from: string; to: string };
const emptyDates: Dates = { from: '', to: '' };

function DateFields({ dates, onChange }: { dates: Dates; onChange: (dates: Dates) => void }) {
  return (
    <div className={cn(grid2, 'max-small:grid-cols-1')}>
      <TextField
        type="date"
        label="From"
        value={dates.from}
        max={dates.to || undefined}
        onChange={(e) => onChange({ ...dates, from: e.target.value })}
      />
      <TextField
        type="date"
        label="To"
        value={dates.to}
        min={dates.from || undefined}
        onChange={(e) => onChange({ ...dates, to: e.target.value })}
      />
    </div>
  );
}

const windows = [
  { value: 'all', label: 'All time' },
  { value: '5y', label: '5 years' },
  { value: '1y', label: '1 year' },
  { value: '6m', label: '6 months' },
  { value: '1m', label: '1 month' },
] as const;
const gameCounts = [
  { value: 'all', label: 'All games' },
  { value: 5, label: 'Last 5' },
  { value: 10, label: 'Last 10' },
  { value: 20, label: 'Last 20' },
] as const;

function TopPlayers({ players, games }: Pick<StatsResponse, 'players' | 'games'>) {
  const [range, setRange] = useState<TopRange>('all');
  const [lastN, setLastN] = useState<LastNGames>('all');
  const [custom, setCustom] = useState<Dates | null>(null);
  const [draft, setDraft] = useState<Dates | null>(null);
  const [expanded, setExpanded] = useState(false);
  const top = useMemo(() => {
    const pool = custom
      ? playersForWindow(players, games, dayStartMs(custom.from), dayEndMs(custom.to), new Date(), lastN)
      : playersForRange(players, games, range, new Date(), lastN);
    return rankBestPlayers(pool, 10);
  }, [players, games, range, custom, lastN]);

  return (
    <Panel title="Top players" icon={Trophy} className="@container" action={<span className={hint}>Rating</span>}>
      <div className="flex min-w-0 flex-col gap-2 @2xs:flex-row @2xs:items-center">
        <Select<LastNGames>
          label="Based on"
          options={gameCounts}
          value={lastN}
          onChange={(value) => { setLastN(value); setExpanded(false); }}
        />
        <div className="flex items-center gap-2 @2xs:contents">
          <Select<TopRange | 'custom'>
            label="Time range"
            options={custom ? [...windows, { value: 'custom', label: 'Custom' }] : windows}
            value={custom ? 'custom' : range}
            onChange={(value) => {
              if (value === 'custom') return;
              setCustom(null);
              setRange(value);
              setExpanded(false);
            }}
          />
          <IconButton
            icon={CalendarDays}
            label="Custom date range"
            aria-pressed={!!custom}
            onClick={() => setDraft(custom ?? emptyDates)}
          />
        </div>
      </div>
      {custom && (
        <p className={hint}>
          {date.format(dayStartMs(custom.from))} – {date.format(dayStartMs(custom.to))}
        </p>
      )}
      {draft && (
        <Dialog title="Date range" onClose={() => setDraft(null)}>
          <DateFields dates={draft} onChange={setDraft} />
          {draft.to && draft.from > draft.to && <Notice>Start date must come before the end date.</Notice>}
          <Button
            kind="primary"
            disabled={!draft.from || !draft.to || draft.from > draft.to}
            onClick={() => {
              setCustom(draft);
              setExpanded(false);
              setDraft(null);
            }}
          >
            Apply
          </Button>
        </Dialog>
      )}
      {!top.length && <p className={hint}>No games in this range.</p>}
      <ol>
        {(expanded ? top : top.slice(0, 3)).map(({ player, rating }, index) => (
          <li key={playerKey(player)} className="flex min-w-0 items-center gap-3 border-t border-line py-3 last:pb-0">
            <PlaceBadge rank={index + 1} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-650" title={player.name}>{player.name}</p>
              <p className="mt-0.5 text-kicker leading-relaxed text-muted tablet:text-meta">
                {player.gamesCompleted} {player.gamesCompleted === 1 ? 'game' : 'games'}
                {player.winRate != null && ` · ${player.winRate}% wins`}
                {player.avgScore != null && ` · ${player.avgScore} avg`}
                {player.bidAccuracy != null && ` · ${player.bidAccuracy}% bids`}
              </p>
            </div>
            <span className="shrink-0 font-display text-xl font-semibold text-accent tabular-nums">
              <span className="sr-only">Rating </span>{rating}
            </span>
          </li>
        ))}
      </ol>
      {top.length > 3 && (
        <Button size="sm" kind="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show top 3' : `Show top ${top.length}`}
          {expanded ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
        </Button>
      )}
    </Panel>
  );
}

function Results<T>({ items, children, empty, page, onPage }: {
  items: T[];
  children: (item: T) => ReactNode;
  empty: string;
  page: number;
  onPage: (page: number) => void;
}) {
  const start = useRef<HTMLDivElement>(null);
  const paged = paginate(items, page, 20);
  function changePage(next: number) {
    onPage(next);
    start.current?.scrollIntoView({ block: 'start' });
  }
  if (!items.length) return <EmptyState icon={Search}>{empty}</EmptyState>;
  return (
    <div className={list} ref={start}>
      {paged.items.map(children)}
      {paged.pages > 1 && (
        <div className="flex items-center justify-between gap-2 p-3">
          <Button size="sm" disabled={paged.page === 1} onClick={() => changePage(paged.page - 1)}>Prev</Button>
          <span role="status" className={hint}>{paged.from}–{paged.to} of {paged.total}</span>
          <Button size="sm" disabled={paged.page === paged.pages} onClick={() => changePage(paged.page + 1)}>Next</Button>
        </div>
      )}
    </div>
  );
}

function Games({ games, search, onChange, showAll }: {
  games: StatsGame[];
  search: GameSearch;
  onChange: (search: GameSearch) => void;
  showAll: boolean;
}) {
  const navigate = useNavigate();
  const { name, from, to, expanded, page } = search;
  const filtered = useMemo(() => filterStatsGames(games, { name, from, to }), [games, name, from, to]);
  const filtering = !!(name.trim() || from || to);
  function rememberSearch() {
    // Save only when opening a game. Names stay out of the URL and typing creates no history entries.
    navigate('.', { replace: true, state: { search, showAll } });
  }
  if (!games.length) return <EmptyState icon={History}>No completed games yet.</EmptyState>;
  return (
    <>
      <div className={row}>
        <TextField
          className="flex-1"
          type="search"
          aria-label="Search games"
          placeholder="Game, player or winner"
          value={name}
          onChange={(e) => onChange({ ...search, name: e.target.value, page: 1 })}
          autoComplete="off"
        />
        <IconButton
          icon={CalendarDays}
          label="Filter by date"
          aria-expanded={expanded}
          onClick={() => onChange({ ...search, expanded: !expanded })}
        />
      </div>
      {expanded && <DateFields dates={{ from, to }} onChange={(dates) => onChange({ ...search, ...dates, page: 1 })} />}
      {filtering && (
        <div className="flex items-center justify-between">
          <p className={hint}>
            {filtered.length} of {games.length}
            {!expanded && (from || to) && ` · ${from || 'Start'} – ${to || 'Today'}`}
          </p>
          <Button kind="ghost" size="sm" onClick={() => onChange({ ...emptyGameSearch, expanded })}>Clear</Button>
        </div>
      )}
      <Results items={filtered} page={page} onPage={(next) => onChange({ ...search, page: next })} empty="No games match these filters.">
        {(game) => (
          <ListAction key={game.id} to={`/games/${game.id}`} state={{ from: 'stats' }} onClick={rememberSearch}>
            <div className="grid min-w-0 flex-1 items-center gap-1 tablet:grid-cols-3 tablet:gap-4">
              <div className="min-w-0">
                <p className={cn(listItemTitle, 'truncate')} title={game.name ?? undefined}>{gameLabel(game).title}</p>
                <p className={listItemMeta}>
                  {date.format(new Date(game.finishedAt ?? game.createdAt))} · {game.playerCount} players
                  {game.isHighTable && ' · High table'}
                </p>
              </div>
              <span className="flex min-w-0 items-center gap-1.5 text-meta font-semibold">
                <Trophy size={16} aria-hidden className="shrink-0 text-warn" />
                <span className="truncate">{game.winner ?? '—'}</span>
                {game.winnerScore != null && <span className="text-accent">{game.winnerScore}</span>}
              </span>
              <span className="text-kicker text-muted tabular-nums tablet:text-right desktop:text-meta">
                {game.highScore !== game.winnerScore && `High ${game.highScore ?? '—'} · `}
                Low {game.lowScore ?? '—'} · Force burns {game.forceBurns}
              </span>
            </div>
          </ListAction>
        )}
      </Results>
    </>
  );
}

function Players({ players, showAll }: { players: StatsPlayer[]; showAll: boolean }) {
  const [name, setName] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const filtered = useMemo(() => filterStatsPlayers(players, name), [players, name]);
  const player = players.find((p) => playerKey(p) === selected);
  function search(value: string) {
    setName(value);
    setPage(1);
  }
  if (!players.length) return <NoPlayers showAll={showAll} />;
  if (player) return <PlayerDetail player={player} onBack={() => setSelected(null)} />;
  return (
    <>
      <div className={row}>
        <TextField
          className="flex-1"
          type="search"
          aria-label="Search players"
          placeholder="Player name"
          value={name}
          onChange={(e) => search(e.target.value)}
          autoComplete="off"
        />
        {name.trim() && (
          <Button kind="ghost" size="sm" onClick={() => search('')}>Clear</Button>
        )}
      </div>
      {name.trim() && <p className={hint}>{filtered.length} of {players.length}</p>}
      <Results items={filtered} page={page} onPage={setPage} empty="No players match this name.">
        {(p) => (
          <ListAction key={playerKey(p)} onClick={() => setSelected(playerKey(p))}>
            <div className="flex min-w-0 flex-1 flex-col gap-1 tablet:flex-row tablet:items-center tablet:gap-4">
              <div className="min-w-0 flex-1">
                <p className={cn(listItemTitle, 'truncate')}>{p.name}</p>
                <p className={listItemMeta}>{p.gamesCompleted} of {p.gamesPlayed} finished</p>
              </div>
              <span className="flex gap-3 text-meta tabular-nums tablet:grid tablet:grid-cols-3 tablet:gap-6">
                <strong className="text-accent">{p.wins} {p.wins === 1 ? 'win' : 'wins'}</strong>
                <span>{p.avgScore ?? '—'} avg</span>
                <span>{percent(p.bidAccuracy)} bids</span>
              </span>
            </div>
          </ListAction>
        )}
      </Results>
    </>
  );
}

function PlayerDetail({ player, onBack }: { player: StatsPlayer; onBack: () => void }) {
  return (
    <>
      <SectionHeading action={<Button autoFocus kind="ghost" size="sm" onClick={onBack}><ArrowLeft size={16} aria-hidden /> Players</Button>}>
        {player.name}
      </SectionHeading>
      <div className={statsGrid}>
        <Metric label="Games played" value={player.gamesPlayed} />
        <Metric label="Finished" value={player.gamesCompleted} />
        <Metric label="Win rate" value={percent(player.winRate)} />
        <Metric label="Avg. score" value={player.avgScore ?? '—'} />
        <Metric label="Best game" value={player.bestScore ?? '—'} />
        <Metric label="Worst game" value={player.worstScore ?? '—'} />
        <Metric label="1st / 2nd / 3rd" value={`${player.wins}/${player.seconds}/${player.thirds}`} />
        <Metric label="Podiums" value={player.podium} />
        <Metric label="Bid accuracy" value={percent(player.bidAccuracy)} />
        <Metric label="Bids made" value={`${player.bidsMade}/${player.roundsPlayed}`} />
        <Metric label="Overtricks" value={player.overtricks} />
        <Metric label="Undertricks" value={player.undertricks} />
        <Metric label="Best round" value={player.biggestRound ?? '—'} />
        <Metric label="Worst round" value={player.smallestRound ?? '—'} />
        <Metric label="Force burns" value={player.forceBurns} />
        <Metric label="Perfect games" value={player.perfectGames} />
      </div>
    </>
  );
}
