import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import type { AuthState, User } from "./types";

type AuthContextValue = AuthState & {
  loading: boolean;
  refresh: () => Promise<void>;
  loginDev: (email: string) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    devAuth: false,
    googleEnabled: false,
    hostedDomain: "setxind.com",
    calendarSync: false,
  });
  const [loading, setLoading] = useState(true);

  async function refresh() {
    const next = await api<AuthState>("/api/auth/me");
    setState(next);
  }

  useEffect(() => {
    refresh()
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      loading,
      refresh,
      async loginDev(email: string) {
        const result = await api<{ user: User }>("/api/auth/dev/login", {
          method: "POST",
          body: JSON.stringify({ email }),
        });
        setState((current) => ({ ...current, user: result.user }));
      },
      async logout() {
        await api("/api/auth/logout", { method: "POST" });
        setState((current) => ({ ...current, user: null }));
      },
    }),
    [state, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider is missing");
  return value;
}
