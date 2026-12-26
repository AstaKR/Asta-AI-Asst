import { Loading } from "./components/Loading";
import { sessionRedirect } from "./lib/sessionRedirect";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";

import { ApiError, api } from "./api";
import type { User } from "./types";

interface AuthValue {
  user: User | null;
  loading: boolean;
  setUser: (u: User | null) => void;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, updateUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const revision = useRef(0);
  const setUser = useCallback((next: User | null) => {
    // A slow session check started before sign-in must not undo it.
    revision.current++;
    updateUser(next);
    setLoading(false);
  }, []);

  const refresh = useCallback(async () => {
    const started = ++revision.current;
    try {
      const current = await api.me();
      if (revision.current === started) updateUser(current);
    } catch (err) {
      if (revision.current === started && err instanceof ApiError && [401, 403].includes(err.status)) updateUser(null);
    } finally {
      if (revision.current === started) setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    await api.logout().catch(() => undefined);
    setUser(null);
  }, [setUser]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo(() => ({ user, loading, setUser, refresh, logout }), [user, loading, setUser, refresh, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading full label="Opening Asta Talk…"/>;
  const redirect = sessionRedirect(user, location.pathname + location.search + location.hash);
  return redirect ? <Navigate to={redirect} replace /> : <>{children}</>;
}
