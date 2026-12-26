import type { TournamentStatus } from '../api';
import { useSyncedData } from './useSyncedData';

export const tournamentStatus: Record<TournamentStatus, string> = {
  OPEN: 'Adding players',
  SEATED: 'Tables ready',
  IN_PROGRESS: 'In progress',
  HIGH_TABLE: 'High table',
  COMPLETED: 'Completed',
};

export function useTournamentData<T>(load: () => Promise<T>, id?: string) {
  return useSyncedData(
    load,
    id ? `tournament:${id}` : 'tournaments',
    id ? 'tournament:update' : 'tournaments:list',
    id ? 'Could not load tournament' : 'Could not load tournaments',
  );
}
