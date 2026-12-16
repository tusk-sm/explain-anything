"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { cloudExploration, type CloudExploration } from "@/lib/cloud-schema";

const account = z.object({ configured: z.boolean(), user: z.object({ id: z.uuid(), email: z.string().optional() }).nullable() });
const historyPage = z.object({ scenes: z.array(cloudExploration).max(30), next: z.string().nullable() });

export async function cloudRequest(path: string, method = "GET", body?: unknown) {
  const response = await fetch(path, { method, credentials: "same-origin", cache: "no-store",
    ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const result = await response.json();
  if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "The account service is unavailable.");
  return result;
}

export function useCloudAccount() {
  const [session, setSession] = useState<z.infer<typeof account>>({ configured: false, user: null });
  const [scenes, setScenes] = useState<CloudExploration[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const generation = useRef(0);
  const historyRequest = useRef(0);
  const identity = useRef<string | null>(null);

  const refreshAccount = useCallback(async () => {
    const revision = ++generation.current;
    try {
      const result = account.parse(await cloudRequest("/api/account"));
      if (revision !== generation.current) return;
      if (identity.current !== (result.user?.id ?? null)) {
        identity.current = result.user?.id ?? null;
        historyRequest.current++;
        setScenes([]);
        setNext(null);
      }
      setSession((previous) => previous.configured === result.configured && previous.user?.id === result.user?.id ? previous : result);
      setError("");
    } catch { if (revision === generation.current) setError("Account connection unavailable. Your browser saves are still here."); }
  }, []);
  const refreshHistory = useCallback(async (cursor?: string) => {
    if (!session.user) return;
    const revision = ++historyRequest.current;
    setLoading(true);
    try {
      const result = historyPage.parse(await cloudRequest(`/api/explorations${cursor ? `?before=${encodeURIComponent(cursor)}` : ""}`));
      if (revision !== historyRequest.current) return;
      setScenes((previous) => cursor ? [...previous, ...result.scenes.filter((entry) => !previous.some((item) => item.id === entry.id))] : result.scenes);
      setNext(result.next);
      setError("");
    } catch (error) { if (revision === historyRequest.current) setError(error instanceof Error ? error.message : "History could not be loaded."); }
    finally { if (revision === historyRequest.current) setLoading(false); }
  }, [session.user]);
  useEffect(() => {
    const timer = window.setTimeout(() => void refreshAccount(), 0);
    const focus = async () => { await refreshAccount(); if (identity.current) void refreshHistory(); };
    window.addEventListener("focus", focus);
    return () => { window.clearTimeout(timer); window.removeEventListener("focus", focus); };
  }, [refreshAccount, refreshHistory]);
  useEffect(() => {
    if (!session.user) return;
    const timer = window.setTimeout(() => void refreshHistory(), 0);
    return () => window.clearTimeout(timer);
  }, [session.user, refreshHistory]);

  async function signOut() {
    await cloudRequest("/api/account", "DELETE");
    generation.current++;
    historyRequest.current++;
    setScenes([]);
    setNext(null);
    identity.current = null;
    setSession((value) => ({ ...value, user: null }));
  }
  return { ...session, scenes, next, error, loading, refreshHistory, refreshAccount, signOut };
}

export function AccountControls({ cloud, dialogRef }: {
  cloud: ReturnType<typeof useCloudAccount>; dialogRef: React.RefObject<HTMLDialogElement | null>;
}) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const result = await cloudRequest("/api/account", "POST", { action: mode, email, password });
      setPassword("");
      if (result.confirmationRequired) {
        setMode("signin");
        setMessage("Check your email and follow the confirmation link. Then return here to sign in.");
      } else {
        await cloud.refreshAccount();
        dialogRef.current?.close();
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not sign in."); }
    finally { setBusy(false); }
  }
  return <>
    {cloud.configured && (cloud.user ? <div className="account-actions">
      <a className="history-link" href="#account-explorations">My history</a>
      <button type="button" disabled={busy} onClick={async () => {
        setBusy(true);
        try { await cloud.signOut(); } catch { setMessage("Could not sign out. Please try again."); dialogRef.current?.showModal(); }
        finally { setBusy(false); }
      }}>Sign out</button>
    </div> : <button type="button" onClick={() => dialogRef.current?.showModal()}>Sign in</button>)}
    <dialog ref={dialogRef} className="account-dialog" aria-labelledby="account-title" onClose={() => setPassword("")}>
      <div className="dialog-heading"><h2 id="account-title">{mode === "signup" ? "Make room for curiosity" : "Welcome back"}</h2>
        <button type="button" aria-label="Close account window" onClick={() => dialogRef.current?.close()}>×</button></div>
      <p>Keep your explanations across devices. Your history stays private until you share a link.</p>
      <form onSubmit={submit}>
        <label htmlFor="account-email">Email</label>
        <input id="account-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
        <label htmlFor="account-password">Password {mode === "signup" && <span>(at least 8 characters)</span>}</label>
        <input id="account-password" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"}
          required minLength={mode === "signup" ? 8 : 1} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
        <p role="status">{message}</p>
        <button className="primary" disabled={busy}>{busy ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}</button>
      </form>
      <button className="account-switch" type="button" disabled={busy} onClick={() => { setMode(mode === "signup" ? "signin" : "signup"); setMessage(""); }}>
        {mode === "signup" ? "Already have an account? Sign in" : "New here? Create an account"}
      </button>
    </dialog>
  </>;
}
