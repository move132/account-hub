import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, isSessionExpiredError, jsonBody, subscribeSessionExpired } from "@/lib/api";
import { useToast } from "./toast-provider";

export interface Session {
  username: string;
  expires_at: number;
}

interface AuthValue {
  session: Session | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  invalidateSession: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);
const MAX_TIMEOUT_MS = 2_147_483_647;

export function AuthProvider({ children }: { children: ReactNode }) {
  const { notify, clear } = useToast();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const sessionRef = useRef<Session | null>(null);
  const loggingOutRef = useRef(false);
  const expiredNoticeRef = useRef(false);
  const revalidatingRef = useRef(false);

  const reload = useCallback(async () => {
    try {
      const data = await api<Session>("/api/v1/auth/session");
      sessionRef.current = data;
      setSession(data);
    } catch {
      sessionRef.current = null;
      setSession(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const invalidateSession = useCallback(() => {
    if (!sessionRef.current) return;
    sessionRef.current = null;
    if (!loggingOutRef.current) {
      expiredNoticeRef.current = true;
    }
    setSession(null);
  }, []);

  useEffect(() => subscribeSessionExpired(() => invalidateSession()), [invalidateSession]);

  useEffect(() => {
    if (session !== null || !expiredNoticeRef.current) return;
    expiredNoticeRef.current = false;
    clear();
    notify("登录已失效", "请重新登录", "warning");
  }, [session, clear, notify]);

  const verifySession = useCallback(async (signal?: AbortSignal) => {
    if (!sessionRef.current || revalidatingRef.current || loggingOutRef.current) return;
    revalidatingRef.current = true;
    try {
      const data = await api<Session>("/api/v1/auth/session", { signal });
      if (signal?.aborted || !sessionRef.current) return;
      if (sessionRef.current.username !== data.username || sessionRef.current.expires_at !== data.expires_at) {
        sessionRef.current = data;
        setSession(data);
      }
    } catch {
      // Session-expired 401 errors are handled globally by subscribeSessionExpired.
    } finally {
      revalidatingRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void verifySession(controller.signal);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    const delay = session.expires_at - Date.now();
    const timer = delay > 0 && delay <= MAX_TIMEOUT_MS
      ? window.setTimeout(() => void verifySession(controller.signal), delay + 1000)
      : undefined;
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [session, verifySession]);

  const login = useCallback(async (username: string, password: string) => {
    const data = await api<Session>("/api/v1/auth/login", {
      method: "POST",
      ...jsonBody({ username, password }),
    });
    expiredNoticeRef.current = false;
    sessionRef.current = data;
    setSession(data);
  }, []);

  const logout = useCallback(async () => {
    loggingOutRef.current = true;
    try {
      await api("/api/v1/auth/logout", { method: "POST", ...jsonBody({}) });
    } catch (error) {
      if (!isSessionExpiredError(error)) {
        throw error;
      }
    } finally {
      loggingOutRef.current = false;
    }
    expiredNoticeRef.current = false;
    sessionRef.current = null;
    setSession(null);
  }, []);

  const value = useMemo(
    () => ({ session, loading, login, logout, invalidateSession }),
    [session, loading, login, logout, invalidateSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
