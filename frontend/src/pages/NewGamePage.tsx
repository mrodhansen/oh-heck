import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Plus, UsersRound, X } from 'lucide-react';
import { api } from '../api';
import { toUserMessage } from '../api/errors';
import { accountPlayerName } from '../auth';
import { MAX_GAME_NAME_LENGTH, MAX_PLAYER_NAME_LENGTH } from '../offline/rules';
import { useAuth } from '../useAuth';
import { SuperScorerToggle } from '../components/SuperScorerToggle';
import { DealerSeatList } from '../components/DealerSeatList';
import { emptySeat, MAX_PLAYERS, MIN_PLAYERS, prepareSeats, startingPlayers } from './gameSetup';
import {
  Button, cn, hint, IconButton, Notice, pageFit, PageHeader,
  Panel, stackSm, TextField,
} from '../ui';

const INITIAL_PLAYERS = 4;

type Step = 'names' | 'dealer';

export default function NewGamePage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const fromHistory = state?.from === 'history';
  const { user } = useAuth();
  const [step, setStep] = useState<Step>('names');
  const [seats, setSeats] = useState(() => Array.from({ length: INITIAL_PLAYERS }, emptySeat));
  const form = useRef<HTMLFormElement>(null);
  const nameFields = useRef<(HTMLInputElement | null)[]>([]);
  const editedNames = useRef(false);
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const [gameName, setGameName] = useState('');
  const [superScorer, setSuperScorer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user || editedNames.current) return;
    const display = accountPlayerName(user);
    if (!display) return;
    setSeats((prev) => prev.map((seat, i) => i === 0 ? { ...seat, name: display, userId: user.id } : seat));
  }, [user]);

  useEffect(() => {
    if (focusIndex === null) return;
    nameFields.current[focusIndex]?.focus();
    setFocusIndex(null);
  }, [focusIndex]);

  useEffect(() => {
    const setup = form.current;
    if (!setup) return;
    // Rotation changes which panel scrolls. Keep the dealer in sight even
    // after a tap outside the list, giving keyboard focus priority.
    const observer = new ResizeObserver(() => {
      const focused = setup.querySelector(':focus');
      const dealer = setup.querySelector('input[name="dealer"]:checked');
      if (dealer !== focused) dealer?.scrollIntoView({ block: 'nearest' });
      focused?.scrollIntoView({ block: 'nearest' });
    });
    observer.observe(setup);
    return () => observer.disconnect();
  }, []);

  function setName(i: number, name: string) {
    editedNames.current = true;
    setError(null);
    setSeats((prev) => prev.map((seat, idx) => idx === i ? { ...seat, name } : seat));
  }

  function addPlayer() {
    if (seats.length >= MAX_PLAYERS) return;
    setFocusIndex(seats.length);
    setSeats((prev) => [...prev, emptySeat()]);
  }

  function removePlayer(i: number) {
    if (seats.length <= MIN_PLAYERS) return;
    editedNames.current = true;
    setError(null);
    setSeats((prev) => prev.filter((_, idx) => idx !== i));
  }

  function goToDealer() {
    const result = prepareSeats(seats);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setError(null);
    setSeats(result.seats);
    setStep('dealer');
  }

  function chooseDealer(index: number) {
    setSeats((prev) => prev.map((seat, i) => ({ ...seat, dealer: i === index })));
  }

  function movePlayer(from: number, to: number) {
    if (from === to || !seats[from] || !seats[to]) return;
    const next = [...seats];
    const [seat] = next.splice(from, 1);
    next.splice(to, 0, seat);
    setSeats(next);
  }

  async function startGame() {
    setError(null);
    setSaving(true);
    try {
      const { names, playerUserIds } = startingPlayers(seats, user?.id);
      const game = await api.createGame(
        names,
        gameName.trim() || undefined,
        {
          playerUserIds,
          ...(superScorer ? { superScorer: true } : {}),
        },
      );
      navigate(`/games/${game.id}`, { state: { from: fromHistory ? 'history' : 'home' } });
    } catch (err) {
      setError(toUserMessage(err, 'Failed to create game'));
      setSaving(false);
    }
  }

  function editNames() {
    if (saving) return;
    setError(null);
    setStep('names');
  }

  const enteringNames = step === 'names';
  return (
    <form
      ref={form}
      className={cn(pageFit, '@container max-w-4xl')}
      onSubmit={(event) => {
        event.preventDefault();
        if (enteringNames) goToDealer();
        else if (!saving) void startGame();
      }}
    >
      <PageHeader
        title={enteringNames ? 'New game' : 'First dealer'}
        back={enteringNames ? (fromHistory ? '/play/single' : '/') : editNames}
        actions={<span className="shrink-0 text-meta font-medium text-muted">Step {enteringNames ? 1 : 2} of 2</span>}
      />
      {error && <Notice>{error}</Notice>}
      <div
        key={step}
        onFocus={(event) => event.target.scrollIntoView({ block: 'nearest' })}
        className={cn(
          'flex min-h-0 flex-1 grid-cols-wide-left grid-rows-setup flex-col gap-3 overflow-y-auto overscroll-contain p-1 tablet:grid tablet:gap-x-5 tablet:gap-y-4 desktop:gap-x-7 phone-land:@xs:grid',
          !enteringNames && '@max-lg:grid-cols-2',
        )}
      >
        <div className="-m-1 flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain scroll-py-1 p-1 tablet:contents phone-land:@xs:contents">
          <div className="row-span-2 -m-1 min-w-0 shrink-0 overflow-y-auto scroll-py-1 p-1">
            {enteringNames ? (
              <Panel
                title="Players"
                icon={UsersRound}
                className="@container max-tablet:gap-3"
                action={seats.length < MAX_PLAYERS && (
                  <Button kind="ghost" size="sm" title="Add player" onClick={addPlayer}>
                    <Plus size={17} aria-hidden /><span className="@max-3xs:sr-only">Add player</span>
                  </Button>
                )}
              >
                <div className="flex min-w-0 flex-col gap-2 tablet:gap-2.5 phone-land:gap-1.5">
                  {seats.map(({ name, userId }, i) => {
                    const isSelf = user && userId === user.id;
                    return (
                      <div key={i} className="flex items-center gap-1">
                        <TextField
                          ref={(input) => { nameFields.current[i] = input; }}
                          type="text"
                          className="flex-1 max-tablet:h-tap @max-3xs:px-2"
                          value={name}
                          onChange={(e) => setName(i, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing && i + 1 < seats.length && name.trim()) {
                              e.preventDefault();
                              nameFields.current[i + 1]?.focus();
                            }
                          }}
                          placeholder={`Player ${i + 1}`}
                          maxLength={MAX_PLAYER_NAME_LENGTH}
                          aria-label={`Player ${i + 1}`}
                          aria-describedby={isSelf ? 'self-label' : undefined}
                          autoComplete="off"
                        />
                        {isSelf && <span id="self-label" className="px-1 text-meta font-semibold text-accent @max-3xs:px-0 @max-3xs:text-kicker">You</span>}
                        {seats.length > MIN_PLAYERS && (
                          <IconButton icon={X} plain label={`Remove player ${i + 1}`} onClick={() => removePlayer(i)} />
                        )}
                      </div>
                    );
                  })}
                </div>
              </Panel>
            ) : (
              <div className={stackSm}>
                <p className={hint}>Drag to reorder seats.</p>
                <DealerSeatList
                  names={seats.map((seat) => seat.name)}
                  dealerIndex={seats.findIndex((seat) => seat.dealer)}
                  onDealer={chooseDealer}
                  onReorder={movePlayer}
                  disabled={saving}
                />
              </div>
            )}
          </div>
          <Panel className="phone-land:@max-sm:px-2 phone-land:@max-sm:text-label">
            {enteringNames ? (
              <TextField
                type="text"
                label="Game name"
                value={gameName}
                onChange={(e) => setGameName(e.target.value)}
                placeholder="Optional"
                maxLength={MAX_GAME_NAME_LENGTH}
              />
            ) : (
              <SuperScorerToggle on={superScorer} onToggle={setSuperScorer} disabled={saving} />
            )}
          </Panel>
        </div>
        <Button type="submit" kind="primary" block disabled={saving}>
          {enteringNames ? 'Next' : saving ? 'Starting…' : 'Start game'}
          {!saving && <ArrowRight size={18} aria-hidden className="phone-land:@max-sm:hidden" />}
        </Button>
      </div>
    </form>
  );
}
