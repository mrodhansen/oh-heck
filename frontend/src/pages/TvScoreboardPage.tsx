import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { GameDetail } from '../api';
import { toUserMessage } from '../api/errors';
import { tvBoardFingerprint } from '../cast/tvStatus';
import { BlockedScreen } from '../components/BlockedScreen';
import { Scoreboard } from '../components/Scoreboard';
import { TvFit } from '../components/TvFit';
import { getCachedGame } from '../offline/db';
import { useGameData } from './useSyncedData';
import {
  Notice,
  card,
  cn,
  placeTone,
  scoreNeg,
  scorePos,
  tvBody,
  tvPlace,
  tvScreen,
  tvStandingList,
  tvStandingName,
  tvStandingRow,
  tvStandings,
  tvTable,
} from '../ui';

export function TvScoreboardPage() {
  const { id } = useParams<{ id: string }>();
  const { data: game, error, refresh, update } = useGameData(id);
  const [cacheError, setCacheError] = useState<string | null>(null);
  const fingerprint = game && tvBoardFingerprint(game);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    // A second window can be scoring locally while both windows are offline.
    const tick = () => {
      void getCachedGame<GameDetail>(id).then((cached) => {
        if (!alive) return;
        setCacheError(null);
        if (cached && tvBoardFingerprint(cached) !== fingerprint) update(cached);
      }).catch((e: unknown) => {
        if (alive) setCacheError(toUserMessage(e, 'Could not read local scores'));
      });
    };
    const interval = window.setInterval(tick, 1500);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      alive = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [id, fingerprint, refresh, update]);

  useEffect(() => {
    const wake = navigator.wakeLock;
    if (!wake) return;
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        sentinel = await wake.request('screen');
      } catch {
        return;
      }
    };
    void request();
    const onVis = () => {
      if (document.visibilityState === 'visible' && !cancelled) {
        void request();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      void sentinel?.release();
    };
  }, []);

  const standings = useMemo(() => {
    if (!game) return [];
    return [...game.standings].sort((a, b) => a.place - b.place);
  }, [game]);

  if (!game || fingerprint === null) {
    return (
      <BlockedScreen
        title="Scoreboard"
        backTo="/"
        loading={!error}
        message={error}
        onRetry={refresh}
      />
    );
  }

  return (
    <div className={tvScreen}>
      {(error || cacheError) && <Notice>{error || cacheError}</Notice>}
      <TvFit layoutKey={fingerprint}>
        <div className={cn('tv-body', tvBody)}>
          <section className={cn(card, tvStandings)}>
            <h1 className="mb-3 shrink-0 font-display text-2xl tracking-tight">Standings</h1>
            <div className={tvStandingList}>
              {standings.map((s) => (
                <div key={s.playerId} className={tvStandingRow(s.place)}>
                  <span className={cn(tvPlace, placeTone(s.place))}>
                    {s.place}
                  </span>
                  <span
                    className={cn(
                      tvStandingName,
                      s.place === 1 && 'font-bold',
                    )}
                  >
                    {s.playerName}
                  </span>
                  <span
                    className={cn(
                      'font-display text-3xl leading-none font-650 tabular-nums',
                      s.total >= 0 ? scorePos : scoreNeg,
                    )}
                  >
                    {s.total}
                  </span>
                </div>
              ))}
            </div>
          </section>
          <div className={cn('tv-table', tvTable)}>
            <Scoreboard game={game} variant="tv" />
          </div>
        </div>
      </TvFit>
    </div>
  );
}
