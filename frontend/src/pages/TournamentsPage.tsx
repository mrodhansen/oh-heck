import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Trophy } from 'lucide-react';
import { api, type TournamentSummary } from '../api';
import { toUserMessage } from '../api/errors';
import { newId } from '../offline/rules';
import {
  Button, Dialog, EmptyState, list, ListAction, ListSummary,
  Notice, Page, PageAction, PageLoading, RetryNotice, SectionHeading, stack, StatusBadge, TextField,
} from '../ui';
import { tournamentStatus, useTournamentData } from './useTournamentData';

const loadTournaments = () => api.listTournaments({ all: true });

export default function TournamentsPage() {
  const { data, error, refresh } = useTournamentData(loadTournaments);
  const [creating, setCreating] = useState(false);
  return (
    <Page
      title="Tournaments"
      width="wide"
      back="/"
      actions={
        <PageAction icon={Plus} aria-label="New tournament" onClick={() => setCreating(true)}>New</PageAction>
      }
    >
      {error && <RetryNotice onRetry={refresh}>{error}</RetryNotice>}
      {!data && !error && <PageLoading onRetry={refresh} />}
      {data?.length === 0 && !error && (
        <EmptyState icon={Trophy}>No tournaments yet.</EmptyState>
      )}
      {data && (
        <>
          <TournamentList title="Active" items={data.filter((t) => t.status !== 'COMPLETED')} />
          <TournamentList title="Completed" items={data.filter((t) => t.status === 'COMPLETED')} />
        </>
      )}
      {creating && <NewTournament onClose={() => setCreating(false)} />}
    </Page>
  );
}

function NewTournament({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [id] = useState(newId);
  const [name, setName] = useState('');
  const [players, setPlayers] = useState<number | ''>(16);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (saving || players === '') return;
    setSaving(true);
    setError(null);
    try {
      const tournament = await api.createTournament({
        id, targetPlayerCount: players, name: name.trim() || undefined,
      });
      navigate(`/play/tournaments/${tournament.id}`);
    } catch (e) {
      setError(toUserMessage(e, 'Could not create tournament'));
      setSaving(false);
    }
  }

  return (
    <Dialog title="New tournament" busy={saving} onClose={onClose}>
      <form className={stack} onSubmit={create} onChange={() => setError(null)}>
        <div className="grid gap-3 phone-land:grid-cols-2">
          <TextField
            label="Players (2–49)"
            type="number"
            min={2}
            max={49}
            required
            inputMode="numeric"
            value={players}
            onChange={(e) => setPlayers(e.target.value === '' ? '' : e.target.valueAsNumber)}
          />
          <TextField
            label="Tournament name"
            placeholder="Optional"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        {error && <Notice reveal>{error}</Notice>}
        <Button type="submit" kind="primary" block disabled={saving}>
          {saving ? 'Creating…' : 'Create tournament'}
        </Button>
      </form>
    </Dialog>
  );
}

function TournamentList({ title, items }: { title: string; items: TournamentSummary[] }) {
  if (!items.length) return null;
  return (
    <>
      <SectionHeading>{title}</SectionHeading>
      <div className={list}>
        {items.map((t) => (
          <ListAction key={t.id} to={`/play/tournaments/${t.id}`}>
            <ListSummary
              title={t.name ?? 'Tournament'}
              detail={
                <>
                  {t.playerCount}{t.status === 'OPEN' && `/${t.targetPlayerCount}`} players
                  {t.tableCount > 0 && ` · ${t.tableCount} ${t.tableCount === 1 ? 'table' : 'tables'}`}
                  {' · '}<time dateTime={t.createdAt}>{new Date(t.createdAt).toLocaleDateString()}</time>
                </>
              }
            >
              {t.status !== 'COMPLETED' && <StatusBadge>{tournamentStatus[t.status]}</StatusBadge>}
            </ListSummary>
          </ListAction>
        ))}
      </div>
    </>
  );
}
