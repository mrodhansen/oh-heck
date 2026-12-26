import { History, Plus } from 'lucide-react';
import { api } from '../api';
import { GameList } from '../components/GameList';
import { EmptyState, Page, PageAction, PageLoading, RetryNotice, SectionHeading } from '../ui';
import { usePageData } from './useSyncedData';

export function GamesPage() {
  const { data: games, error, refresh } = usePageData(api.listGames, 'Could not load games');
  const inProgress = games?.filter((g) => g.status !== 'COMPLETED');
  const finished = games?.filter((g) => g.status === 'COMPLETED');
  return (
    <Page
      width="wide"
      title="History"
      back="/"
      actions={
        <PageAction icon={Plus} to="/new" state={{ from: 'history' }}>New game</PageAction>
      }
    >
      {error && <RetryNotice onRetry={refresh}>{error}</RetryNotice>}
      {!games && !error && <PageLoading onRetry={refresh} />}
      {games?.length === 0 && !error && <EmptyState icon={History}>No games yet.</EmptyState>}
      {inProgress && inProgress.length > 0 && (
        <>
          <SectionHeading>In progress</SectionHeading>
          <GameList games={inProgress} from="history" />
        </>
      )}
      {finished && finished.length > 0 && (
        <>
          <SectionHeading>Completed</SectionHeading>
          <GameList games={finished} from="history" />
        </>
      )}
    </Page>
  );
}
