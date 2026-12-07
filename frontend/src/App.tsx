import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { PlayModePage } from './pages/PlayModePage';
import { ScoreModePage } from './pages/ScoreModePage';
import { HomePage } from './pages/HomePage';
import { NewGamePage } from './pages/NewGamePage';
import { GamePage } from './pages/GamePage';
import { StatsPage } from './pages/StatsPage';
import { StatsChatPage } from './pages/StatsChatPage';
import { RulesPage } from './pages/RulesPage';
import { AccountPage } from './pages/AccountPage';
import { ClaimableGamesPage } from './pages/ClaimableGamesPage';
import { TournamentsPage } from './pages/TournamentsPage';
import { UploadGamePage } from './pages/UploadGamePage';
import { TournamentPage } from './pages/TournamentPage';
import { LiveHubPage } from './pages/LiveHubPage';
import { LiveSessionPage } from './pages/LiveSessionPage';
import { TvScoreboardPage } from './pages/TvScoreboardPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { AppUpdateBanner } from './components/AppUpdateBanner';
import { SyncStatus } from './components/SyncStatus';
import { useAuth } from './useAuth';
import {
  appMain,
  brand,
  brandTitle,
  cn,
  navLinkClass,
  navLinks,
  rulesHelpClass,
  topbar,
} from './ui';

export function App() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const inGame = pathname.startsWith('/games/');
  const inLive = pathname.startsWith('/live/');
  const inTv = /\/games\/[^/]+\/tv$/.test(pathname);
  const inTournamentDeep =
    pathname.startsWith('/play/tournaments/') &&
    pathname !== '/play/tournaments';
  const hideChrome = inGame || inLive || inTournamentDeep;
  const onStats = pathname === '/stats' || pathname.startsWith('/stats/');
  const onUpload = pathname === '/play/upload';
  const wideDesktop = onStats || onUpload;

  return (
    <div
      className={cn(
        'app-shell',
        hideChrome && 'app-shell-game',
        wideDesktop && 'app-shell-stats',
        inTv && 'app-shell-tv',
      )}
    >
      {!inTv && <AppUpdateBanner />}
      {!hideChrome && (
        <header className={topbar}>
          <div className={brand}>
            <h1 className={brandTitle}>Oh Heck</h1>
            <NavLink
              to="/rules"
              className={({ isActive }) => rulesHelpClass(isActive)}
              title="Rules"
              aria-label="Rules"
            >
              ?
            </NavLink>
          </div>
          <nav className={navLinks}>
            <NavLink
              to="/"
              end
              className={({ isActive }) => cn(navLinkClass(isActive), 'shrink-0')}
            >
              Play
            </NavLink>
            <NavLink
              to="/stats"
              className={({ isActive }) => cn(navLinkClass(isActive), 'shrink-0')}
            >
              Stats
            </NavLink>
            <NavLink
              to="/account"
              className={({ isActive }) =>
                cn(navLinkClass(isActive), 'max-w-24 truncate')
              }
            >
              {user ? user.firstName : 'Account'}
            </NavLink>
          </nav>
        </header>
      )}
      {!inTv && <SyncStatus />}
      <main className={appMain}>
        <Routes>
          <Route path="/" element={<PlayModePage />} />
          <Route path="/play/live" element={<LiveHubPage />} />
          <Route path="/live/:id" element={<LiveSessionPage />} />
          <Route path="/play/score" element={<ScoreModePage />} />
          <Route path="/play/single" element={<HomePage />} />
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
      </main>
    </div>
  );
}
