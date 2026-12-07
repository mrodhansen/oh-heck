import { useEffect, useState } from 'react';
import {
  getPwaUpdateState,
  onPwaUpdateChange,
  type PwaUpdateState,
} from './pwa/update';

/** Reactive PWA update availability and apply status. */
export function usePwaUpdate(): PwaUpdateState {
  const [state, setState] = useState(getPwaUpdateState);
  useEffect(() => {
    setState(getPwaUpdateState());
    return onPwaUpdateChange(setState);
  }, []);
  return state;
}
