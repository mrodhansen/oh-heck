import { Component, lazy, Suspense, type ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { PlayModePage } from './pages/PlayModePage';
import { GamesPage } from './pages/GamesPage';
import { GamePage } from './pages/GamePage';
import { RulesPage } from './pages/RulesPage';
import { ClaimableGamesPage } from './pages/ClaimableGamesPage';
import { TvScoreboardPage } from './pages/TvScoreboardPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { AppUpdateBanner } from './components/AppUpdateBanner';
import { SyncStatus } from './components/SyncStatus';
import { AppHeader } from './components/AppHeader';
import { cn, gutters, Page, PageLoading, ReloadNotice } from './ui';

const NewGamePage = lazy(() => import('./pages/NewGamePage'));
const StatsPage = lazy(() => import('./pages/StatsPage'));
const StatsChatPage = lazy(() => import('./pages/StatsChatPage'));
const AccountPage = lazy(() => import('./pages/AccountPage'));
const TournamentsPage = lazy(() => import('./pages/TournamentsPage'));
const TournamentPage = lazy(() => import('./pages/TournamentPage'));
const UploadGamePage = lazy(() => import('./pages/UploadGamePage'));
const LiveHubPage = lazy(() => import('./pages/LiveHubPage'));
const LiveSessionPage = lazy(() => import('./pages/LiveSessionPage'));

class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <Page title="Oh Heck" back="/" width="narrow">
          <ReloadNotice>Couldn’t open this page.</ReloadNotice>
        </Page>
      );
    }
    return (
      <Suspense fallback={<><h1 className="sr-only">Oh Heck</h1><PageLoading /></>}>
        {this.props.children}
      </Suspense>
    );
  }
}

export function App() {
  const { pathname } = useLocation();
  const inGame = pathname.startsWith('/games/');
  const inLive = pathname.startsWith('/live/');
  const inTv = /\/games\/[^/]+\/tv$/.test(pathname);
  const inTournamentDeep =
    pathname.startsWith('/play/tournaments/') &&
    pathname !== '/play/tournaments';
  const atTable = inGame || inLive || inTournamentDeep;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {!atTable && <AppHeader />}
      <main
        className={cn(
          'mx-auto flex min-h-0 w-full min-w-0 flex-1 flex-col',
          gutters,
          atTable
            ? 'pt-game-top pb-game-bottom desktop:pt-5 desktop:pb-5'
            : 'max-w-desktop pt-5 pb-game-bottom desktop:pt-10 desktop:pb-6 short:pt-3 phone-land:pt-2',
          atTable && !inTv && 'max-w-game-lg',
        )}
      >
        {!inTv && <AppUpdateBanner />}
        {!inGame && !inLive && <SyncStatus quiet={pathname === '/' || pathname === '/play/score' || pathname === '/play/live'} />}
        <PageBoundary key={pathname}>
          <Routes>
            <Route path="/" element={<PlayModePage />} />
            <Route path="/play/live" element={<LiveHubPage />} />
            <Route path="/live/:id" element={<LiveSessionPage />} />
            <Route path="/play/score" element={<PlayModePage />} />
            <Route path="/play/single" element={<GamesPage />} />
            <Route path="/new" element={<NewGamePage />} />
            <Route path="/play/upload" element={<UploadGamePage />} />
            <Route path="/play/tournaments" element={<TournamentsPage />} />
            <Route path="/play/tournaments/:id" element={<TournamentPage />} />
            <Route path="/games/:id/tv" element={<TvScoreboardPage />} />
            <Route path="/games/:id" element={<GamePage />} />
            <Route path="/stats/chat" element={<StatsChatPage />} />
            <Route path="/stats" element={<StatsPage />} />
            <Route path="/account" element={<AccountPage />} />
            <Route path="/account/claimable" element={<ClaimableGamesPage />} />
            <Route path="/rules" element={<RulesPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </PageBoundary>
      </main>
    </div>
  );
}
