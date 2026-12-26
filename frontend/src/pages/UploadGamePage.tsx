import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, FileUp, NotebookPen, Upload } from 'lucide-react';
import { api } from '../api';
import { formatRateLimitNotice, toUserMessage } from '../api/errors';
import { EditRoundModal } from '../components/EditRoundModal';
import { GameNotes } from '../components/GameNotes';
import { Scoreboard } from '../components/Scoreboard';
import { ToastNotice } from '../components/ToastNotice';
import { compressScorecardImage } from '../compressScorecardImage';
import {
  draftFromParsed, draftToImportBody, draftToPreviewGame, validateImportForSave,
  type ImportDraft,
} from '../importDraft';
import { parseExportFile } from '../importParse';
import { MAX_GAME_NAME_LENGTH, MAX_PLAYER_NAME_LENGTH, newId } from '../offline/rules';
import { signInLink, useAuth } from '../useAuth';
import { useApiStatus } from '../useOnline';
import {
  ActionTile, Button, Dialog, Disclosure, Loading, Notice, Page, PageAction, Panel, TextField,
} from '../ui';

export default function UploadGamePage() {
  const { user, loading } = useAuth();
  const ready = useApiStatus() === 'ready';
  const fileRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<ImportDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [reading, setReading] = useState<'file' | 'photo' | null>(null);

  async function read(file: File, source: 'file' | 'photo') {
    setError(null);
    setToast(null);
    setReading(source);
    try {
      if (source === 'photo') {
        const image = await compressScorecardImage(file);
        const parsed = await api.parseScorecardImage(image);
        setDraft(draftFromParsed(parsed, true));
      } else {
        setDraft({ ...parseExportFile(file.name, await file.text()), aiImport: false });
      }
    } catch (e) {
      const limit = formatRateLimitNotice(e, 'scorecard scanning');
      if (limit) setToast(limit);
      else setError(toUserMessage(e, source === 'photo' ? 'Could not scan scorecard' : 'Could not read file'));
    } finally {
      setReading(null);
    }
  }

  if (draft) {
    return <ReviewGame initial={draft} ready={ready} onReset={() => setDraft(null)} />;
  }

  return (
    <Page title="Import game" width="wide" back="/" error={error}>
      <ToastNotice message={toast} onClose={() => setToast(null)} />
      <input
        ref={fileRef}
        type="file"
        accept=".xml,.json,.csv,text/xml,application/json,text/csv"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void read(file, 'file');
        }}
      />
      <input
        ref={photoRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void read(file, 'photo');
        }}
      />
      {reading ? <Loading label={reading === 'file' ? 'Reading game…' : 'Scanning scorecard…'} /> : (
        <div className="grid shrink-0 gap-3 tablet:grid-cols-2 desktop:gap-5 phone-land:grid-cols-2">
          <ActionTile
            title="Upload a file"
            description="CSV, JSON or XML"
            icon={FileUp}
            onClick={() => fileRef.current?.click()}
          />
          {user ? (
            <ActionTile
              title="Scan a scorecard"
              description={ready ? 'Read a photo with AI' : 'Connection required'}
              icon={Camera}
              tone="gold"
              disabled={!ready}
              onClick={() => photoRef.current?.click()}
            />
          ) : (
            <ActionTile title="Scan a scorecard" description={loading ? 'Checking account…' : 'Sign in to scan'} icon={Camera} tone="gold" {...signInLink} />
          )}
        </div>
      )}
    </Page>
  );
}

function ReviewGame({ initial, ready, onReset }: {
  initial: ImportDraft;
  ready: boolean;
  onReset: () => void;
}) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(initial);
  const [gameId] = useState(newId);
  const [editRound, setEditRound] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<'save' | 'reset' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const preview = draftToPreviewGame(draft);
  const players = [...draft.players].sort((a, b) => a.seatIndex - b.seatIndex);
  const [validationError] = validateImportForSave(draft);
  const canSave = !validationError && ready && !saving;

  function editDraft(next: ImportDraft) {
    setError(null);
    setDraft(next);
  }

  async function save() {
    if (!canSave) return;
    setError(null);
    setSaving(true);
    try {
      const game = await api.importGame({
        ...draftToImportBody(draft),
        id: gameId,
        playerIds: players.map((p) => p.id),
      });
      navigate(`/games/${game.id}`, { replace: true });
    } catch (e) {
      setError(toUserMessage(e, 'Could not save imported game'));
      setSaving(false);
      setConfirm(null);
    }
  }

  return (
    <Page
      title="Review game"
      back={() => setConfirm('reset')}
      width="full"
      actions={
        <PageAction icon={Upload} disabled={!canSave} onClick={() => setConfirm('save')}>Import</PageAction>
      }
      error={error ?? validationError}
    >
      {!ready && <Notice tone="warning">Connect to save the game.</Notice>}
      <Panel>
        <TextField
          label="Game name"
          maxLength={MAX_GAME_NAME_LENGTH}
          value={draft.name ?? ''}
          placeholder="Optional"
          onChange={(e) => editDraft({ ...draft, name: e.target.value || null })}
        />
        <div className="grid min-w-0 grid-cols-2 gap-3 desktop:grid-cols-4 phone-land:tablet:grid-cols-4">
          {players.map((p) => (
            <TextField
              key={p.id}
              label={`Seat ${p.seatIndex + 1}`}
              maxLength={MAX_PLAYER_NAME_LENGTH}
              value={p.name}
              onChange={(e) => editDraft({
                ...draft,
                players: draft.players.map((x) => x.id === p.id ? { ...x, name: e.target.value } : x),
              })}
            />
          ))}
        </div>
      </Panel>
      <Disclosure title={draft.notes.length ? `Notes (${draft.notes.length})` : 'Notes'} icon={NotebookPen}>
        <GameNotes notes={draft.notes} onSave={async (notes) => editDraft({ ...draft, notes })} />
      </Disclosure>
      <Scoreboard game={preview} allowIncompleteEdit onEditRound={setEditRound} />
      {editRound !== null && (
        <EditRoundModal
          game={preview}
          roundNumber={editRound}
          allowIncomplete
          onClose={() => setEditRound(null)}
          onSave={async (payload) => {
            editDraft({
              ...draft,
              rounds: draft.rounds.map((round) => {
                if (round.number !== editRound) return round;
                return {
                  ...round,
                  forceBurn: payload.forceBurn,
                  entries: round.entries.map((entry) => {
                    const bid = payload.bids.find((b) => b.playerId === entry.playerId);
                    const tricks = payload.tricks.find((t) => t.playerId === entry.playerId);
                    if (!bid || !tricks) throw new Error('Missing bid or tricks for a player');
                    return { ...entry, bid: bid.bid, tricksTaken: tricks.tricksTaken };
                  }),
                };
              }),
            });
          }}
        />
      )}
      {confirm && (
        <Dialog
          title={confirm === 'save' ? 'Import game?' : 'Discard game?'}
          busy={saving}
          onClose={() => setConfirm(null)}
        >
          {confirm === 'save' ? (
            <>
              <p>{players.length} players · {draft.rounds.length} rounds</p>
              {!ready && <Notice>Reconnect to save this game.</Notice>}
              <Button kind="primary" disabled={!canSave} onClick={save}>{saving ? 'Saving…' : 'Save game'}</Button>
            </>
          ) : (
            <>
              <p>Your edits will be lost.</p>
              <Button kind="danger" onClick={onReset}>Start over</Button>
            </>
          )}
        </Dialog>
      )}
    </Page>
  );
}
