import { useEffect, useRef } from 'react';
import type { LiveAuth } from './live/types';
import { joinRoom, leaveRoom, onEvent } from './socket';

/** Join a socket room and re-run `onUpdate` when `event` fires. */
export function useSocketRoom(
  room: string | null | undefined,
  event: string,
  onUpdate: () => void,
  seat?: Pick<LiveAuth, 'token' | 'playerId'>,
) {
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;
  const { token, playerId } = seat ?? {};

  useEffect(() => {
    if (!room) return;
    joinRoom(room, token);
    const update = () => onUpdateRef.current();
    const off = onEvent(event, update);
    // A change may have happened while this client was disconnected.
    const offConnect = onEvent('connect', update);
    return () => {
      off();
      offConnect();
      leaveRoom(room);
    };
    // Starting a game replaces the lobby seat with a player. Rejoin so a
    // disconnect will free the right seat, even if the token did not change.
  }, [room, event, token, playerId]);
}
