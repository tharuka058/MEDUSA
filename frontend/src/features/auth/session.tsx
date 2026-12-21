import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { useOnline } from "../offline/network";

const apiBase = import.meta.env.VITE_API_BASE_URL || `${location.protocol}//${location.hostname}:8000/api/v1`;
const offlineLogout = "medusa-offline-signout";
type User = { id: string; display_alias: string; avatar_initials: string };
type Session = { user: User; access_token: string; expires_in: number };
type AuthState = { status: "loading" | "anonymous" | "authenticated" | "unavailable"; user: User | null };
type Credentials = { email: string; password: string; display_alias?: string; language?: string };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

let session: Session | null = null;
let expiresAt = 0;
let state: AuthState = { status: "loading", user: null };
let pendingRefresh: Promise<Session | null> | null = null;
let generation = 0;
const listeners = new Set<(next: AuthState) => void>();
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("medusa-session");

function publish(next: Session | null, status: AuthState["status"]) {
  session = next;
  expiresAt = next ? Date.now() + next.expires_in * 1000 : 0;
  state = { status, user: next?.user ?? null };
  listeners.forEach((listener) => listener(state));
}

channel?.addEventListener("message", ({ data }) => {
  if (data === "signed-out" || data === "account-changed") {
    generation++;
    publish(null, "anonymous");
  }
});

async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (path.startsWith("/auth/") && init.method === "POST") headers.set("X-MEDUSA-CSRF", "1");
  const response = await fetch(`${apiBase}${path}`, { ...init, headers, credentials: "include", cache: "no-store" });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(response.status, data?.error?.message ?? "Unable to complete the request.");
  }
  return response.status === 204 ? undefined as T : (await response.json()) as T;
}

async function withCookieLock<T>(operation: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request("medusa-refresh-cookie", operation) : operation();
}

export function lockLocalSession() {
  try { localStorage.setItem(offlineLogout, "1"); } catch { /* Keep clearing this tab if storage is blocked. */ }
  generation++;
  publish(null, "anonymous");
  channel?.postMessage("signed-out");
}

function renew(): Promise<Session | null> {
  if (localStorage.getItem(offlineLogout)) {
    publish(null, "anonymous");
    return Promise.resolve(null);
  }
  if (!pendingRefresh) {
    const started = generation;
    pendingRefresh = withCookieLock(async () => {
      if (started !== generation) return null;
      try {
        const next = await request<Session>("/auth/refresh", { method: "POST" });
        if (started !== generation) return null;
        if (session && session.user.id !== next.user.id) {
          publish(null, "anonymous");
          return null;
        }
        publish(next, "authenticated");
        return next;
      } catch (error) {
        if (started !== generation) return null;
        if (error instanceof ApiError && error.status === 401) {
          publish(null, "anonymous");
          return null;
        }
        if (!session) publish(null, "unavailable");
        throw error;
      }
    }).finally(() => { pendingRefresh = null; });
  }
  return pendingRefresh;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!navigator.onLine) throw new ApiError(503, "This feature requires a connection to the MEDUSA server.");
  if (!session) throw new ApiError(401, "Please sign in again.");
  const started = generation;
  const current = expiresAt - Date.now() < 15_000 ? await renew() : session;
  if (!current) throw new ApiError(401, "Please sign in again.");
  try {
    return await request<T>(path, init, current.access_token);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401 || started !== generation) throw error;
    const next = session && session.access_token !== current.access_token ? session : await renew();
    if (!next || next.user.id !== current.user.id) throw error;
    return request<T>(path, init, next.access_token);
  }
}

async function authenticate(mode: "login" | "register", credentials: Credentials) {
  await withCookieLock(async () => {
    const next = await request<Session>(`/auth/${mode}`, { method: "POST", body: JSON.stringify(credentials) });
    localStorage.removeItem(offlineLogout);
    generation++;
    publish(next, "authenticated");
    channel?.postMessage("account-changed");
  });
}

async function logout() {
  if (!navigator.onLine) {
    localStorage.setItem(offlineLogout, "1");
    generation++;
    publish(null, "anonymous");
    channel?.postMessage("signed-out");
    return;
  }
  await withCookieLock(async () => {
    if (!session) return;
    try {
      await request<void>("/auth/logout", { method: "POST" }, session.access_token);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      let next: Session;
      try {
        next = await request<Session>("/auth/refresh", { method: "POST" });
      } catch (refreshError) {
        if (!(refreshError instanceof ApiError) || refreshError.status !== 401) throw refreshError;
        generation++;
        publish(null, "anonymous");
        channel?.postMessage("signed-out");
        return;
      }
      if (next.user.id === session.user.id) await request<void>("/auth/logout", { method: "POST" }, next.access_token);
    }
    generation++;
    publish(null, "anonymous");
    channel?.postMessage("signed-out");
  });
}

export async function requestPasswordReset(email: string, language: string) {
  if (!navigator.onLine) throw new ApiError(503, "This feature requires a connection to the MEDUSA server.");
  return request<{ status: string; message: string }>("/auth/password-reset/request", {
    method: "POST", body: JSON.stringify({ email, language }),
  });
}

export async function confirmPasswordReset(token: string, password: string) {
  if (!navigator.onLine) throw new ApiError(503, "This feature requires a connection to the MEDUSA server.");
  await withCookieLock(async () => {
    await request<void>("/auth/password-reset/confirm", { method: "POST", body: JSON.stringify({ token, password }) });
    // Every session of the account was revoked by the server; drop this one in all tabs too.
    generation++;
    publish(null, "anonymous");
    channel?.postMessage("signed-out");
  });
}

const AuthContext = createContext<AuthState>(state);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState(state);
  useEffect(() => {
    listeners.add(setCurrent);
    if (state.status === "loading") void renew().catch(() => undefined);
    return () => { listeners.delete(setCurrent); };
  }, []);
  return <AuthContext.Provider value={current}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return { ...useContext(AuthContext), authenticate, logout, restore: renew };
}

export function Protected({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const current = useLocation();
  const online = useOnline();
  if (!online && !auth.user) return <Navigate to="/offline" replace />;
  if (auth.status === "loading") return <main className="auth-page" role="status">Restoring your session…</main>;
  if (auth.status === "unavailable") return <main className="auth-page"><div className="panel auth-panel">
    <h1>We can't reach MEDUSA right now</h1>
    <p>Check your connection and try again. You can use the offline tools while the server is unavailable.</p>
    <button className="button full" onClick={() => void auth.restore().catch(() => undefined)}>Try again</button>
    <p className="auth-alt"><Link to="/offline">Use offline tools instead</Link></p>
  </div></main>;
  if (!auth.user) return <Navigate to="/login" replace state={{ returnTo: current.pathname }} />;
  return children;
}

export async function publicResource(path: "/resources" | `/${"academy/public-lessons" | "public-library"}?language=${"en" | "si" | "ta"}`, signal?: AbortSignal) {
  const response = await fetch(`${apiBase}${path}`, { credentials: "omit", cache: "no-store", signal, redirect: "error" });
  if (!response.ok || !response.headers.get("content-type")?.startsWith("application/json")) {
    throw new Error("Public resources could not be downloaded.");
  }
  return response.json();
}
