import { useSyncExternalStore } from 'react';
import { getApiStatus, isOnline, onApiStatusChange, type ApiStatus } from './api/health';

export function useOnline(): boolean {
  return useSyncExternalStore(onApiStatusChange, isOnline, isOnline);
}

export function useApiStatus(): ApiStatus {
  return useSyncExternalStore(onApiStatusChange, getApiStatus, getApiStatus);
}
