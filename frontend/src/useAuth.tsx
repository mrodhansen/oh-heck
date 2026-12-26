import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onApiStatusChange } from './api/health';
import { isNetworkFailure } from './api/errors';
import { authApi, type AuthUser } from './auth';

type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  refresh: () => Promise<void>;
  setUser: (user: AuthUser | null) => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export const signInLink = { to: '/account', state: 'return-after-sign-in' } as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setCurrentUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const version = useRef(0);

  const setUser = useCallback((next: AuthUser | null) => {
    // A sign-in or sign-out supersedes any account check still in flight.
    version.current++;
    setCurrentUser(next);
    setLoading(false);
  }, []);

  const refresh = useCallback(async () => {
    const request = ++version.current;
    try {
      const res = await authApi.me();
      if (request === version.current) setCurrentUser(res.user);
    } catch (e) {
      if (request === version.current && !isNetworkFailure(e)) setCurrentUser(null);
    } finally {
      if (request === version.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return onApiStatusChange((status) => {
      if (status === 'ready') void refresh();
    });
  }, [refresh]);

  const value = useMemo(
    () => ({ user, loading, refresh, setUser }),
    [user, loading, refresh, setUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth requires AuthProvider');
  }
  return ctx;
}
