"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Session = { access_token: string; refresh_token: string; expires_at?: number; user?: { id: string; email?: string } };
type Workspace = { id: string; name: string; slug: string; description: string };
type Member = { workspaceId: string; userId: string; role: "owner" | "admin" | "member" | "viewer"; joinedAt: string };
type Role = "admin" | "member" | "viewer";

const STORAGE_KEY = "unified-app-session-v1";
const CURRENT_WORKSPACE_KEY = "unified-app-current-workspace-v1";

function config() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
  if (!url || !key) throw new Error("Не заданы NEXT_PUBLIC_SUPABASE_URL и NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  return { url, key };
}

async function authRequest(path: string, body?: unknown, token?: string) {
  const { url, key } = config();
  const response = await fetch(url + path, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body ?? {}),
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || "Ошибка Supabase Auth");
  return data;
}

export default function UnifiedAppClient() {
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeId, setActiveId] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [workspaceName, setWorkspaceName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("member");
  const [acceptToken, setAcceptToken] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const activeWorkspace = useMemo(() => workspaces.find((w) => w.id === activeId) || null, [workspaces, activeId]);

  const api = useCallback(async (path: string, init: RequestInit = {}) => {
    if (!session?.access_token) throw new Error("Сначала войдите в систему.");
    const response = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init.headers || {}), Authorization: `Bearer ${session.access_token}` },
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
    return data;
  }, [session]);

  const loadWorkspaces = useCallback(async () => {
    const data = await api("/api/unified/workspaces");
    const rows = (data.workspaces || []) as Workspace[];
    setWorkspaces(rows);
    const saved = typeof window !== "undefined" ? window.localStorage.getItem(CURRENT_WORKSPACE_KEY) : null;
    const next = rows.some((w) => w.id === activeId) ? activeId : rows.some((w) => w.id === saved) ? saved! : rows[0]?.id || "";
    setActiveId(next);
    if (next) window.localStorage.setItem(CURRENT_WORKSPACE_KEY, next);
  }, [api, activeId]);

  const loadMembers = useCallback(async (workspaceId: string) => {
    if (!workspaceId) { setMembers([]); return; }
    const data = await api(`/api/unified/workspaces/${encodeURIComponent(workspaceId)}/members`);
    setMembers(data.members || []);
  }, [api]);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (raw) setSession(JSON.parse(raw) as Session);
    } catch { window.sessionStorage.removeItem(STORAGE_KEY); }
  }, []);

  useEffect(() => {
    if (!session) { setWorkspaces([]); setMembers([]); return; }
    void loadWorkspaces().catch((e) => setError(e instanceof Error ? e.message : "Не удалось загрузить пространства"));
  }, [session, loadWorkspaces]);

  useEffect(() => {
    if (activeId) {
      window.localStorage.setItem(CURRENT_WORKSPACE_KEY, activeId);
      void loadMembers(activeId).catch((e) => setError(e instanceof Error ? e.message : "Не удалось загрузить участников"));
    } else setMembers([]);
  }, [activeId, loadMembers]);

  async function run(action: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "Операция не выполнена"); }
    finally { setBusy(false); }
  }

  async function signIn() {
    await run(async () => {
      const data = mode === "signin"
        ? await authRequest("/auth/v1/token?grant_type=password", { email, password })
        : await authRequest("/auth/v1/signup", { email, password });
      if (!data.access_token) {
        setNotice("Регистрация принята. Подтвердите email по ссылке из письма, затем войдите.");
        return;
      }
      const next = { access_token: data.access_token, refresh_token: data.refresh_token, expires_at: data.expires_at, user: data.user } as Session;
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setSession(next); setPassword(""); setNotice("Вход выполнен.");
    });
  }

  async function refreshSession() {
    if (!session?.refresh_token) return;
    const data = await authRequest("/auth/v1/token?grant_type=refresh_token", { refresh_token: session.refresh_token });
    const next = { access_token: data.access_token, refresh_token: data.refresh_token, expires_at: data.expires_at, user: data.user } as Session;
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setSession(next);
  }

  async function logout() {
    await run(async () => {
      if (session?.access_token) await authRequest("/auth/v1/logout", {}, session.access_token).catch(() => undefined);
      window.sessionStorage.removeItem(STORAGE_KEY); setSession(null); setNotice("Вы вышли из системы.");
    });
  }

  async function createWorkspace() {
    await run(async () => {
      const data = await api("/api/unified/workspaces", { method: "POST", body: JSON.stringify({ name: workspaceName }) });
      setWorkspaceName(""); setNotice("Рабочее пространство создано.");
      await loadWorkspaces(); setActiveId(data.workspace.id);
    });
  }

  async function inviteMember() {
    await run(async () => {
      const data = await api(`/api/unified/workspaces/${encodeURIComponent(activeId)}/members`, {
        method: "POST", body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      setInviteEmail("");
      setNotice(`Приглашение создано. Передайте токен пользователю безопасным каналом: ${data.acceptanceToken}`);
      await loadMembers(activeId);
    });
  }

  async function acceptInvitation() {
    await run(async () => {
      await api("/api/unified/invitations/accept", { method: "POST", body: JSON.stringify({ token: acceptToken.trim() }) });
      setAcceptToken(""); setNotice("Приглашение принято."); await loadWorkspaces();
    });
  }

  async function transferOwnership(userId: string) {
    await run(async () => {
      await api(`/api/unified/workspaces/${encodeURIComponent(activeId)}/ownership`, {
        method: "POST", body: JSON.stringify({ userId }),
      });
      setNotice("Владелец рабочего пространства изменён."); await loadMembers(activeId);
    });
  }

  const role = members.find((m) => m.userId === session?.user?.id)?.role;

  return (
    <main className="min-h-screen bg-[#0b1020] px-4 py-8 text-slate-100 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[.24em] text-cyan-300">OmniRoute · Unified App</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">Рабочее пространство</h1>
            <p className="mt-2 text-sm text-slate-400">Командный контур, участники и роли. Управление доступом выполняется на сервере.</p>
          </div>
          {session && <button onClick={() => void logout()} disabled={busy} className="rounded-xl border border-slate-700 px-4 py-2 text-sm hover:bg-slate-800">Выйти</button>}
        </header>

        {(notice || error) && <div role="status" className={`mb-5 rounded-xl border px-4 py-3 text-sm ${error ? "border-rose-500/40 bg-rose-500/10 text-rose-200" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"}`}>{error || notice}</div>}

        {!session ? (
          <section className="mx-auto max-w-md rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-2xl">
            <h2 className="text-xl font-semibold">{mode === "signin" ? "Вход через Supabase" : "Создать аккаунт"}</h2>
            <p className="mt-2 text-sm text-slate-400">Используется Supabase Auth. Существующая авторизация OmniRoute не изменяется.</p>
            <label className="mt-5 block text-sm text-slate-300">Email</label>
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 outline-none focus:border-cyan-400" />
            <label className="mt-4 block text-sm text-slate-300">Пароль</label>
            <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 outline-none focus:border-cyan-400" />
            <button onClick={() => void signIn()} disabled={busy || !email || !password} className="mt-5 w-full rounded-xl bg-cyan-400 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">{busy ? "Подождите…" : mode === "signin" ? "Войти" : "Зарегистрироваться"}</button>
            <button onClick={() => setMode(mode === "signin" ? "signup" : "signin")} className="mt-4 w-full text-sm text-cyan-300 hover:text-cyan-200">{mode === "signin" ? "Нет аккаунта? Зарегистрироваться" : "Уже есть аккаунт? Войти"}</button>
          </section>
        ) : (
          <>
            <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold">Мои пространства</h2>
                  <span className="rounded-full bg-slate-800 px-2.5 py-1 text-xs text-slate-300">{workspaces.length}</span>
                </div>
                <select value={activeId} onChange={(e) => setActiveId(e.target.value)} className="mt-4 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3">
                  {workspaces.length === 0 && <option value="">Нет пространств</option>}
                  {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
                {activeWorkspace && <p className="mt-3 text-xs text-slate-400">{activeWorkspace.description || "Без описания"} · Ваша роль: <b className="text-cyan-300">{role || "—"}</b></p>}
                <div className="mt-5 border-t border-slate-800 pt-4">
                  <label className="text-sm text-slate-300">Новое пространство</label>
                  <input value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} placeholder="Например, BI & Analytics" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3" />
                  <button onClick={() => void createWorkspace()} disabled={busy || !workspaceName.trim()} className="mt-3 w-full rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-50">Создать пространство</button>
                </div>
                <div className="mt-5 border-t border-slate-800 pt-4">
                  <label className="text-sm text-slate-300">Принять приглашение</label>
                  <input value={acceptToken} onChange={(e) => setAcceptToken(e.target.value)} placeholder="Одноразовый токен приглашения" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-xs" />
                  <button onClick={() => void acceptInvitation()} disabled={busy || !acceptToken.trim()} className="mt-3 w-full rounded-xl border border-cyan-500/50 px-4 py-2.5 text-sm text-cyan-200 disabled:opacity-50">Принять приглашение</button>
                </div>
                <button onClick={() => void run(refreshSession)} disabled={busy} className="mt-5 text-xs text-slate-400 underline">Обновить сессию Supabase</button>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><h2 className="text-lg font-semibold">Участники</h2><p className="mt-1 text-xs text-slate-400">{activeWorkspace?.name || "Выберите пространство"}</p></div>
                  <button onClick={() => void run(() => loadMembers(activeId))} disabled={busy || !activeId} className="rounded-lg border border-slate-700 px-3 py-2 text-xs">Обновить</button>
                </div>
                <div className="mt-4 divide-y divide-slate-800">
                  {members.map((m) => (
                    <div key={m.userId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div><p className="text-sm font-medium">{m.userId === session.user?.id ? "Вы" : m.userId}</p><p className="mt-1 text-xs text-slate-500">Добавлен: {new Date(m.joinedAt).toLocaleDateString()}</p></div>
                      <div className="flex items-center gap-2"><span className="rounded-full bg-slate-800 px-3 py-1 text-xs text-cyan-200">{m.role}</span>{role === "owner" && m.role !== "owner" && <button onClick={() => void transferOwnership(m.userId)} disabled={busy} className="text-xs text-amber-300 underline">Передать владение</button>}</div>
                    </div>
                  ))}
                  {activeId && members.length === 0 && <p className="py-6 text-sm text-slate-500">Нет данных об участниках.</p>}
                  {!activeId && <p className="py-6 text-sm text-slate-500">Создайте пространство или примите приглашение.</p>}
                </div>
                {activeId && (role === "owner" || role === "admin") && <div className="mt-5 border-t border-slate-800 pt-4">
                  <h3 className="text-sm font-semibold">Пригласить участника</h3>
                  <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_140px_auto]">
                    <input value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} type="email" placeholder="user@example.com" className="min-w-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm" />
                    <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as Role)} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm"><option value="member">Member</option><option value="viewer">Viewer</option>{role === "owner" && <option value="admin">Admin</option>}</select>
                    <button onClick={() => void inviteMember()} disabled={busy || !inviteEmail.trim()} className="rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-50">Пригласить</button>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">Email-рассылка пока не подключена. Токен будет показан один раз — передайте его приглашённому безопасным способом.</p>
                </div>}
              </div>
            </section>
            <section className="mt-5 rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4 text-sm text-amber-100/80">
              <b className="text-amber-200">Режим разработки.</b> Пока включены только Supabase Auth и управление рабочими пространствами. Чаты, агенты, RAG, файлы, Python/SQL и мониторинг не подключены к workspace-изоляции; не используйте их для совместной работы до завершения соответствующего этапа.
            </section>
          </>
        )}
        <footer className="mt-8 text-center text-xs text-slate-600">Unified App · Team Workspaces · Local SQLite + Supabase Auth</footer>
      </div>
    </main>
  );
}
