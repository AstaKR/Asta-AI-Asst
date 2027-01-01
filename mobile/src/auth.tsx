import * as SecureStore from "expo-secure-store";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { ApiError, api, setAuthToken } from "./api";
import { getApiUrl, loadServerUrl, saveServerUrl } from "./config";
import { registerForPush, unregisterPush } from "./lib/push";
import type { Preferences, User } from "./types";

const TOKEN_KEY = "api_token";

interface AuthValue {
  user: User | null;
  loading: boolean;
  signIn: (token: string, user: User) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Deletes the account on the server for good, then forgets it on this phone. Throws when the server refuses. */
  deleteAccount: (password: string) => Promise<void>;
  /** Changes the password. Every other device is signed out; this phone carries on with the new token. */
  changePassword: (oldPassword: string, newPassword: string) => Promise<void>;
  /** Applies preference changes in the app at once, then saves them on the server. */
  updatePreferences: (prefs: Partial<Preferences>) => Promise<void>;
  /** Switches to another server (null = the built-in one). Accounts belong to a server, so this signs out. */
  changeServer: (url: string | null) => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const signOut = useCallback(async () => {
    await unregisterPush();
    await api.logout().catch(() => undefined);
    setAuthToken(null);
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    setUser(null);
  }, []);

  const deleteAccount = useCallback(async (password: string) => {
    await api.deleteAccount(password); // the server drops this phone's push and sign-in tokens with the account
    setAuthToken(null);
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    setUser(null);
  }, []);

  const changePassword = useCallback(async (oldPassword: string, newPassword: string) => {
    const res = await api.changePassword(oldPassword, newPassword);
    if (!res?.token) return; // an older server keeps the same token
    setAuthToken(res.token);
    await SecureStore.setItemAsync(TOKEN_KEY, res.token);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setUser(await api.me());
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setAuthToken(null);
        await SecureStore.deleteItemAsync(TOKEN_KEY);
        setUser(null);
      }
    }
  }, []);

  useEffect(() => {
    (async () => {
      await loadServerUrl();
      // The API token lives in the OS keystore (Android Keystore / iOS Keychain), not plain storage.
      const token = await SecureStore.getItemAsync(TOKEN_KEY);
      if (token) {
        setAuthToken(token);
        await refresh();
      }
      setLoading(false);
    })();
  }, [refresh]);

  const signIn = useCallback(async (token: string, u: User) => {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
    setAuthToken(token);
    setUser(u);
  }, []);

  const updatePreferences = useCallback(async (prefs: Partial<Preferences>) => {
    setUser((u) => (u ? { ...u, preferences: { ...u.preferences, ...prefs } } : u));
    await api.savePreferences(prefs);
  }, []);

  const changeServer = useCallback(
    async (url: string | null) => {
      if (url === getApiUrl()) return;
      if (user) await signOut();
      else {
        setAuthToken(null);
        await SecureStore.deleteItemAsync(TOKEN_KEY);
      }
      await saveServerUrl(url);
    },
    [user, signOut],
  );

  // Register this phone for incoming-call notifications whenever someone is signed in.
  const userId = user?.id;
  useEffect(() => {
    if (userId) void registerForPush();
  }, [userId]);

  const value = useMemo(
    () => ({ user, loading, signIn, signOut, deleteAccount, changePassword, refresh, updatePreferences, changeServer }),
    [user, loading, signIn, signOut, deleteAccount, changePassword, refresh, updatePreferences, changeServer],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}
