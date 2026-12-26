import { useCallback, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Armchair, Plus, Trophy, UsersRound, X } from 'lucide-react';
import { api, type TournamentDetail, type TournamentFinalStanding, type TournamentTable } from '../api';
import { toUserMessage } from '../api/errors';
import { MAX_PLAYER_NAME_LENGTH } from '../offline/rules';
import { BlockedScreen } from '../components/BlockedScreen';
import { SuperScorerToggle } from '../components/SuperScorerToggle';
import {
  Button, ButtonLink, cn, hint, IconButton, list, ListAction, listItem,
  listItemMeta, listItemTitle, Notice, Page, PageLoading, Panel, PlaceBadge,
  RetryNotice, row, SectionHeading, stack, stackSm, StatusBadge, TextField,
} from '../ui';
import { tournamentStatus, useTournamentData } from './useTournamentData';

const tournaments = '/play/tournaments';

export default function TournamentPage() {
  const { id } = useParams<{ id: string }>();
  if (!id) return <BlockedScreen title="Tournament" backTo={tournaments} message="Tournament not found" />;
  return <Tournament key={id} id={id} />;
}

function Tournament({ id }: { id: string }) {
  const load = useCallback(() => api.getTournament(id), [id]);
  const { data: tournament, error, update, refresh } = useTournamentData(load, id);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const table = tournament?.tables.find((item) => item.id === selectedId);
  if (table) {
    return <TableDetail tournamentId={id} table={table} onBack={() => setSelectedId(null)} />;
  }

  const status = tournament?.status;
  const finished = status === 'COMPLETED';
  const tables = tournament && [...tournament.tables].sort((a, b) =>
    a.isHighTable === b.isHighTable ? a.tableNumber - b.tableNumber : a.isHighTable ? -1 : 1,
  );

  return (
    <Page
      title={tournament?.name ?? 'Tournament'}
      back={tournaments}
      width="wide"
      bodyKey={status === 'OPEN' ? 'registration' : finished ? 'results' : 'tables'}
      actions={status && status !== 'OPEN' && <StatusBadge>{tournamentStatus[status]}</StatusBadge>}
    >
      {error && <RetryNotice onRetry={refresh}>{error}</RetryNotice>}
      {!tournament && !error && <PageLoading onRetry={refresh} />}
      {tournament?.highTableError && <Notice>{tournament.highTableError}</Notice>}
      {tournament && status === 'OPEN' && <Registration tournament={tournament} update={update} />}
      {tournament && status !== 'OPEN' && (
        <div className={cn(
          'grid shrink-0 items-start gap-5',
          finished && tournament.finalStandings && 'md:grid-cols-2',
        )}>
          {finished && tournament.finalStandings && <Standings rows={tournament.finalStandings} />}
          <section className={stackSm}>
            <SectionHeading icon={Armchair}>{finished ? 'Games' : 'Tables'}</SectionHeading>
            <div className={list}>
              {tables?.map((item) => (
                <TableRow key={item.id} table={item} onSelect={() => setSelectedId(item.id)} />
              ))}
            </div>
          </section>
        </div>
      )}
    </Page>
  );
}

function Registration({ tournament, update }: {
  tournament: TournamentDetail;
  update: (tournament: TournamentDetail) => void;
}) {
  const [name, setName] = useState('');
  const [action, setAction] = useState<'add' | 'remove' | 'seat' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { id, players, targetPlayerCount, proposedTableSizes, proposedTableSizesError } = tournament;
  const canSeat = players.length >= targetPlayerCount && !proposedTableSizesError;
  const busy = action !== null;

  async function change(kind: NonNullable<typeof action>, save: () => Promise<TournamentDetail>) {
    if (busy) return;
    setAction(kind);
    setError(null);
    try {
      update(await save());
      if (kind === 'add') setName('');
    } catch (e) {
      setError(toUserMessage(e, 'Could not update tournament'));
    } finally {
      setAction(null);
      if (kind === 'add') input.current?.focus();
    }
  }

  function add(event: FormEvent) {
    event.preventDefault();
    if (name.trim()) void change('add', () => api.addTournamentPlayer(id, name.trim()));
  }

  return (
    <div className="grid shrink-0 items-start gap-4 @xl/page:grid-cols-2 phone-land:@sm/page:grid-cols-2 phone-land:gap-3">
      <div className={cn(stack, 'top-0 @xl/page:sticky phone-land:@sm/page:sticky')}>
        <Panel
          title="Players"
          icon={UsersRound}
          className="@container"
          action={<StatusBadge>{players.length}/{targetPlayerCount}</StatusBadge>}
        >
          {players.length < 49 && (
            <form className={row} onSubmit={add}>
              <TextField
                ref={input}
                aria-label="Player name"
                placeholder="Player name"
                className="flex-1 @max-tile:px-2"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
                maxLength={MAX_PLAYER_NAME_LENGTH}
                autoComplete="off"
                readOnly={busy}
              />
              <Button
                type="submit"
                title="Add"
                kind={canSeat ? 'default' : 'primary'}
                className="@max-tile:w-tap @max-tile:px-0"
                disabled={busy || !name.trim()}
              >
                <Plus size={17} aria-hidden /> <span className="@max-tile:sr-only">Add</span>
              </Button>
            </form>
          )}
          {proposedTableSizes && (
            <p className={hint}>Players per table: {proposedTableSizes.join(' · ')}</p>
          )}
          {error && <Notice reveal>{error}</Notice>}
          {proposedTableSizesError && <Notice>{proposedTableSizesError}</Notice>}
          {canSeat && (
            <Button
              kind="primary"
              block
              disabled={busy || !!name.trim()}
              onClick={() => change('seat', () => api.seatTournament(id))}
            >
              {action === 'seat' ? 'Seating…' : 'Fill tables'}
            </Button>
          )}
        </Panel>
      </div>
      {players.length > 0 && (
        <ol className={list}>
          {players.map((p, index) => (
            <li className="flex items-center gap-3 border-b border-line py-1 pr-1.5 pl-4 last:border-b-0" key={p.id}>
              <span className="w-5 text-meta text-muted tabular-nums">{index + 1}</span>
              <span className="min-w-0 flex-1 font-semibold wrap-anywhere">{p.name}</span>
              <IconButton
                icon={X}
                plain
                label={`Remove ${p.name}`}
                disabled={busy}
                onClick={() => change('remove', () => api.removeTournamentPlayer(id, p.id))}
              />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function tableTitle(table: TournamentTable) {
  return table.isHighTable ? 'High table' : `Table ${table.tableNumber}`;
}

function tableStatus(table: TournamentTable) {
  if (table.status === 'COMPLETED') return 'Done';
  if (table.status === 'IN_PROGRESS' || table.gameStatus === 'BIDDING' || table.gameStatus === 'PLAYING') {
    return table.currentRound != null ? `Round ${table.currentRound}` : 'Playing';
  }
  return table.status === 'READY' ? 'Ready' : 'Waiting';
}

function TableRow({ table, onSelect }: { table: TournamentTable; onSelect: () => void }) {
  const winner = table.standings?.find((player) => player.place === 1);
  const action = table.gameId ? { to: `/games/${table.gameId}` } : { onClick: onSelect };
  return (
    <ListAction {...action}>
      <div className="min-w-0 flex-1">
        <p className={listItemTitle}>{tableTitle(table)}</p>
        <p className={cn(listItemMeta, 'wrap-anywhere')}>{table.seats.map((seat) => seat.name).join(', ')}</p>
        {table.status === 'COMPLETED' && winner && (
          <p className="mt-1 flex items-center gap-1.5 text-meta font-semibold wrap-anywhere text-accent">
            <Trophy size={15} aria-hidden className="shrink-0 text-warn" /> {winner.playerName}
          </p>
        )}
      </div>
      <StatusBadge>{tableStatus(table)}</StatusBadge>
    </ListAction>
  );
}

function TableDetail({ tournamentId, table, onBack }: {
  tournamentId: string;
  table: TournamentTable;
  onBack: () => void;
}) {
  const navigate = useNavigate();
  const [superScorer, setSuperScorer] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seats = [...table.seats].sort((a, b) => a.seatIndex - b.seatIndex);
  const canStart = table.status === 'READY' && !table.gameId;
  async function start() {
    if (starting || !canStart) return;
    setStarting(true);
    setError(null);
    try {
      const { game } = await api.startTournamentTable(tournamentId, table.id, { superScorer });
      navigate(`/games/${game.id}`);
    } catch (e) {
      setError(toUserMessage(e, 'Could not start game'));
      setStarting(false);
    }
  }
  return (
    <Page back={onBack} title={tableTitle(table)} width="wide" error={error}>
      <div className="grid shrink-0 items-start gap-4 tablet:grid-cols-2 phone-land:grid-cols-2">
        <ol className={cn(list, '@container')}>
          {seats.map((seat) => (
            <li key={seat.id} className={cn(listItem, seat.isDealer && 'bg-mint')}>
              <span className="text-meta text-muted tabular-nums">{seat.seatIndex + 1}</span>
              <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 wrap-anywhere">
                <div className="min-w-0">
                  <p className={listItemTitle}>{seat.name}</p>
                  {seat.sourcePlace != null && (
                    <p className={listItemMeta}>Table {seat.sourceTableNumber} · {placeLabel(seat.sourcePlace)} ({seat.sourceScore})</p>
                  )}
                </div>
                {seat.isDealer && <strong className="text-meta text-accent @max-tile:w-full">Deals first</strong>}
              </div>
            </li>
          ))}
        </ol>
        <div className={cn(stack, 'tablet:sticky tablet:top-0 phone-land:sticky phone-land:top-0')}>
          {canStart && (
            <>
              <Panel><SuperScorerToggle on={superScorer} onToggle={setSuperScorer} disabled={starting} /></Panel>
              <Button kind="primary" block disabled={starting} onClick={start}>
                {starting ? 'Starting…' : 'Start game'}
              </Button>
            </>
          )}
          {table.gameId && (
            <ButtonLink kind="primary" block to={`/games/${table.gameId}`}>
              {table.status === 'COMPLETED' ? 'View game' : 'Open game'}
            </ButtonLink>
          )}
          {!table.gameId && !canStart && <Notice tone="info">Waiting for the table to be ready.</Notice>}
        </div>
      </div>
    </Page>
  );
}

function placeLabel(place: number) {
  if (place === 1) return '1st';
  if (place === 2) return '2nd';
  if (place === 3) return '3rd';
  return `${place}th`;
}

function Standings({ rows }: { rows: TournamentFinalStanding[] }) {
  return (
    <section className={stackSm}>
      <SectionHeading icon={Trophy}>Final standings</SectionHeading>
      <ol className={list}>
        {rows.map((item) => (
          <li key={item.tournamentPlayerId} className={listItem}>
            <PlaceBadge rank={item.place} />
            <div className="min-w-0 flex-1 wrap-anywhere">
              <p className={listItemTitle}>{item.name}</p>
              <p className={listItemMeta}>
                {item.source === 'HIGH_TABLE' && (
                  <>High table{item.highTablePlace != null && ` ${placeLabel(item.highTablePlace)}`} · </>
                )}
                {item.prelimTableNumber != null && `Table ${item.prelimTableNumber}`}
                {item.prelimPlace != null && ` ${placeLabel(item.prelimPlace)}`}
              </p>
            </div>
            <strong className="tabular-nums">{item.score}</strong>
          </li>
        ))}
      </ol>
    </section>
  );
}
