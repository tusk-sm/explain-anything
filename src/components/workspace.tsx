"use client";

import { createParser } from "@openuidev/lang-core";
import { Renderer, type OpenUIError } from "@openuidev/react-lang";
import { APICallError, DefaultChatTransport } from "ai";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import GenerationPending from "@/components/generation-pending";
import { AccountControls, cloudRequest, useCloudAccount } from "@/components/cloud-account";
import { sharedExploration } from "@/lib/cloud-schema";
import { declaredNumericState } from "@/lib/exploration-context";
import type { ExperimentCheck } from "@/lib/experiment-check";
import { historyKey, historyLimit, readHistory, type SavedExploration } from "@/lib/exploration-history";
import { explorationFollowUps } from "@/lib/follow-up-questions";
import { library } from "@/lib/library";
import { MAX_QUESTION_LENGTH, PLAN_TIMEOUT_MS, SCENE_TIMEOUT_MS } from "@/lib/limits";
import { readProgramStream } from "@/lib/program-stream";
import { hasConnectedSliders, hasValidInitialModels, prepareExperiment } from "@/lib/program-validation";
import { readGenerationFailure } from "@/lib/generation-failure";

const transport = new DefaultChatTransport();
const parser = createParser(library.toJSONSchema(), library.root);

const starters = [
  { topic: "physics", category: "Space & motion", question: "Why do satellites stay in orbit instead of falling to Earth?" },
  { topic: "technology", category: "Algorithms", question: "How does binary search find an answer so quickly?" },
  { topic: "biology", category: "The living world", question: "How do vaccines help the immune system remember?" },
  { topic: "economics", category: "Everyday patterns", question: "Why does compound interest grow faster over time?" },
] as const;

type Exploration = {
  id: string;
  program: string;
  question: string;
  title: string;
  followUps?: string[];
  defaults?: Record<string, unknown>;
  state?: Record<string, number>;
  kind: "Live exploration" | "Saved exploration";
  contract?: ExperimentCheck;
  source?: "cloud" | "shared";
  token?: string;
  viewId?: string;
};

function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function reject(program: string, error: string) {
  try { window.localStorage.setItem("explain-anything:last-rejection", program.slice(0, 20000)); } catch { /* diagnostics only */ }
  return { error };
}

function checkProgram(program: string, state?: Record<string, number>, contract?: ExperimentCheck) {
  const prepared = prepareExperiment(program, parser, library, contract);
  if ("failure" in prepared) return reject(program, `The scene failed validation (${prepared.failure}). Try again.`);
  const { rendered } = prepared;
  const title = rendered.root?.props.title;
  const restored = state ? declaredNumericState(rendered.stateDeclarations, state) : undefined;
  const usable = restored && hasConnectedSliders({ ...rendered, stateDeclarations: { ...rendered.stateDeclarations, ...restored } })
    && hasValidInitialModels(rendered, library, restored);
  return { program: prepared.program, title: typeof title === "string" ? title.trim().slice(0, 100) || "Untitled exploration" : "Untitled exploration",
    defaults: rendered.stateDeclarations, restored: usable ? restored : undefined };
}

const historyChanged = `${historyKey}:updated`;
function subscribeHistory(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(historyChanged, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(historyChanged, notify);
  };
}

const emptySnapshot = () => "[]";
function browserHistory() {
  try { return window.localStorage.getItem(historyKey) ?? emptySnapshot(); }
  catch { return emptySnapshot(); }
}

export default function Workspace({ shareToken }: { shareToken?: string }) {
  const [question, setQuestion] = useState("");
  const [current, setCurrent] = useState<Exploration>();
  const [pending, setPending] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState("");
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState<{ question: string; message: string; diagnosticId?: string }>();
  const [invalidResult, setInvalidResult] = useState<string>();
  const snapshot = useSyncExternalStore(subscribeHistory, browserHistory, emptySnapshot);
  const history = useMemo(() => readHistory(snapshot), [snapshot]);
  const active = useRef<AbortController | null>(null);
  const intro = useRef<HTMLElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const latestState = useRef<{ id: string; values: Record<string, unknown> } | null>(null);
  const cloud = useCloudAccount();
  const accountDialog = useRef<HTMLDialogElement>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [shareLink, setShareLink] = useState("");
  const [sharedLoading, setSharedLoading] = useState(Boolean(shareToken));
  const [reaction, setReaction] = useState({ liked: false, likes: 0 });
  const previousUser = useRef<string | null>(null);
  const cloudOperation = useRef(0);
  const reactionId = current?.id;
  const reactionToken = current?.token;
  useEffect(() => {
    if (!reactionId || !cloud.configured) return;
    let active = true;
    cloudRequest(`/api/likes?id=${reactionId}${reactionToken ? `&token=${reactionToken}` : ""}`).then((result) => {
      if (active) setReaction(result);
    }).catch(() => { /* An unsaved guest scene has no reactions yet. */ });
    return () => { active = false; };
  }, [reactionId, reactionToken, cloud.configured, cloud.user?.id]);
  useEffect(() => {
    const user = cloud.user?.id ?? null;
    if (previousUser.current && previousUser.current !== user) {
      cloudOperation.current++;
      setCloudBusy(false);
      active.current?.abort();
      active.current = null;
      setPending(false);
      setCurrent(undefined);
      setQuestion("");
      setFailure(undefined);
      setShareLink("");
      setMessage("");
    }
    previousUser.current = user;
  }, [cloud.user?.id]);
  useEffect(() => {
    if (!shareToken) return;
    let active = true;
    cloudRequest(`/api/shares/${encodeURIComponent(shareToken)}`).then((input) => {
      if (!active) return;
      const { exploration: entry, liked, likes } = sharedExploration.parse(input);
      if (entry.registry !== library.id) throw new Error("This explanation requires a different library version.");
      const checked = checkProgram(entry.program, entry.state, entry.contract);
      if ("error" in checked) throw new Error(checked.error);
      setCurrent({ ...entry, question: entry.question ?? entry.title, kind: "Saved exploration", source: "shared", token: shareToken,
        defaults: checked.defaults, state: checked.restored });
      setQuestion(entry.question ?? entry.title);
      setReaction({ liked, likes });
      setFailure(undefined);
    }).catch((error) => { if (active) setMessage(error instanceof Error ? error.message : "This link is unavailable."); })
      .finally(() => { if (active) setSharedLoading(false); });
    return () => { active = false; };
  }, [shareToken]);

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (pending) {
      intro.current?.scrollIntoView({ block: "start" });
      cancelButton.current?.focus({ preventScroll: true });
    }
  }, [pending]);
  useEffect(() => {
    if (current && !pending && !failure) resultHeading.current?.focus({ preventScroll: true });
  }, [current, pending, failure]);

  async function explore(text: string) {
    text = text.trim();
    if (active.current || !text || text.length > MAX_QUESTION_LENGTH) return;
    cloudOperation.current++;
    setCloudBusy(false);
    const controller = new AbortController();
    const id = newId();
    active.current = controller;
    if (current) setCurrent({ ...current, state: captureState(current) });
    setPending(true);
    setPendingQuestion(text);
    setQuestion(text);
    setMessage("");
    setShareLink("");
    setReaction({ liked: false, likes: 0 });
    setFailure(undefined);
    const fail = (message: string) => setFailure({ question: text, message });

    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(
        SCENE_TIMEOUT_MS + PLAN_TIMEOUT_MS + 5_000)]);
      const stream = await transport.sendMessages({
        trigger: "submit-message",
        chatId: id,
        messageId: undefined,
        messages: [{ id, role: "user", parts: [{ type: "text", text }] }],
        abortSignal: signal,
      });
      let contract: ExperimentCheck | undefined;
      let followUps: string[] | undefined;
      let persistence: { saved: boolean; reused: boolean } | undefined;
      const program = await readProgramStream(stream, signal, undefined, (check) => { contract = check; },
        (questions) => { followUps = questions; }, (info) => { persistence = info; });

      if (active.current !== controller) return;
      if (!program || !contract) {
        fail("The model did not finish a working interactive scene.");
        return;
      }
      if (contract.fallback) {
        fail("Scene generation failed. The older response contains only a text substitute.");
        return;
      }
      const checked = checkProgram(program, undefined, contract);
      if ("error" in checked) {
        fail(checked.error);
        return;
      }
      setCurrent({
        id, program: checked.program, question: text, kind: "Live exploration",
        title: checked.title, defaults: checked.defaults, followUps, contract,
      });
      if (cloud.user) void cloud.refreshHistory();
      if (cloud.user && persistence && !persistence.saved) setMessage("Your explanation is ready, but wasn't saved. Use Save to account to retry.");
      else if (persistence?.reused) setMessage("Opened a reviewed explanation from the library.");
    } catch (error) {
      if (active.current !== controller) return;
      const observed = APICallError.isInstance(error) ? readGenerationFailure(error.responseBody) : null;
      if (observed) {
        setFailure({ question: text, ...observed });
        return;
      }
      const status = APICallError.isInstance(error) ? error.statusCode : undefined;
      if (status === 503) fail("Live generation is not available right now. Please try again later.");
      else if (status === 422) fail("The generated scene did not pass the technical checks. No substitute answer is shown.");
      else if (status === 502) fail("Experiment planning failed. Check the OpenRouter key and model, or try again.");
      else fail("The request was interrupted or the service is unavailable. Your question is still here to try again.");
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPending(false);
      }
    }
  }

  function cancel() {
    active.current?.abort();
    active.current = null;
    setPending(false);
    if (current) setQuestion(current.question);
    setMessage(current ? "Request cancelled. Your previous exploration is back." : "Request cancelled. Your question is still here.");
  }

  function writeHistory(entries: SavedExploration[], success: string) {
    try {
      window.localStorage.setItem(historyKey, JSON.stringify(entries));
      window.dispatchEvent(new Event(historyChanged));
      setMessage(success);
    } catch {
      setMessage("Browser storage is unavailable. No saved explorations were changed.");
    }
  }

  function captureState(entry: Exploration) {
    return declaredNumericState(entry.defaults ?? {}, { ...entry.state,
      ...(latestState.current?.id === entry.id ? latestState.current.values : {}) });
  }

  function saveCurrent() {
    if (pending || current?.kind !== "Live exploration" || !current.title || !library.id) return;
    const existing = readHistory(browserHistory());
    if (existing.some(({ id }) => id === current.id)) return;
    if (existing.length >= historyLimit) {
      setMessage("Saved explorations are full. Remove one before saving another.");
      return;
    }
    const { id, title, program, question, followUps, contract } = current;
    writeHistory([{ id, title, program, question, followUps, contract, registry: library.id, state: captureState(current) }, ...existing],
      "Exploration saved on this device.");
  }

  function reopen(entry: SavedExploration, source?: "cloud") {
    if (pending) return;
    cloudOperation.current++;
    setCloudBusy(false);
    if (entry.registry !== library.id) {
      setMessage("This saved exploration requires a different library version.");
      return;
    }
    const checked = checkProgram(entry.program, entry.state, entry.contract);
    if ("error" in checked) {
      setMessage("This saved exploration could not be reopened.");
      return;
    }
    latestState.current = null;
    setCurrent({
      id: entry.id, viewId: newId(), program: checked.program, kind: "Saved exploration", title: entry.title, source, contract: entry.contract,
      question: entry.question ?? entry.title, followUps: entry.followUps,
      defaults: checked.defaults, state: checked.restored,
    });
    setQuestion(entry.question ?? entry.title);
    setShareLink("");
    setReaction({ liked: false, likes: 0 });
    setFailure(undefined);
    setMessage(!checked.restored && entry.state && Object.keys(entry.state).length
      ? "Saved settings could not be restored. Original settings opened instead." : "");
  }

  function snapshotCurrent(entry: Exploration, id = entry.id): SavedExploration {
    return { id, title: entry.title, question: entry.question, program: entry.program, followUps: entry.followUps,
      contract: entry.contract, registry: library.id!, state: captureState(entry) };
  }
  async function accountAction(action: "save" | "share") {
    if (!current || cloudBusy || pending) return;
    if (!cloud.user) { accountDialog.current?.showModal(); return; }
    setCloudBusy(true);
    const operation = ++cloudOperation.current;
    setMessage("");
    try {
      const id = current.source === "shared" ? newId() : current.id;
      await cloudRequest("/api/explorations", "POST", snapshotCurrent(current, id));
      if (operation !== cloudOperation.current) return;
      if (action === "share") {
        const { path } = await cloudRequest(`/api/explorations/${id}/share`, "POST", { state: captureState(current) });
        if (operation !== cloudOperation.current) return;
        setShareLink(new URL(path, window.location.origin).href);
        setMessage("Link created. Anyone with this link can open this snapshot.");
      } else setMessage("Explanation and settings saved to your account.");
      if (current.source === "shared") {
        setCurrent({ ...current, id, viewId: newId(), source: "cloud", token: undefined, state: captureState(current) });
        setReaction({ liked: false, likes: 0 });
      } else setCurrent({ ...current, source: "cloud" });
      await cloud.refreshHistory();
    } catch (error) { if (operation === cloudOperation.current) setMessage(error instanceof Error ? error.message : "Could not save this explanation."); }
    finally { if (operation === cloudOperation.current) setCloudBusy(false); }
  }
  async function likeCurrent() {
    if (!current || cloudBusy) return;
    if (!cloud.user) { accountDialog.current?.showModal(); return; }
    setCloudBusy(true);
    const operation = ++cloudOperation.current;
    try {
      if (current.source !== "shared") await cloudRequest("/api/explorations", "POST", snapshotCurrent(current));
      const result = await cloudRequest("/api/likes", "POST", { id: current.id, token: current.token ?? null, liked: !reaction.liked });
      if (operation === cloudOperation.current) setReaction(result);
    } catch (error) { if (operation === cloudOperation.current) setMessage(error instanceof Error ? error.message : "Could not update your like."); }
    finally { if (operation === cloudOperation.current) setCloudBusy(false); }
  }

  function reportErrors(id: string, errors: OpenUIError[]) {
    if (errors.some((error) => error.severity !== "warning")) setInvalidResult(id);
    else setInvalidResult((previous) => previous === id ? undefined : previous);
  }

  const compact = pending || sharedLoading || current !== undefined || failure !== undefined;
  const followUps = current ? explorationFollowUps(current.followUps, current.title) : [];

  return (
    <>
      <header className="site-header">
        <Link className="wordmark" href="/" aria-label="Explain Anything home" onNavigate={() => {
          cloudOperation.current++;
          setCloudBusy(false);
          active.current?.abort();
          active.current = null;
          setPending(false);
          setCurrent(undefined);
          setFailure(undefined);
          setQuestion("");
          setMessage("");
          setShareLink("");
        }}>
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32"><circle cx="10" cy="22" r="5" /><path d="m14 18 7-7" /><rect x="19" y="4" width="9" height="9" rx="2" /></svg>
          </span>
          Explain Anything
        </Link>
        <nav className="header-actions" aria-label="Your explorations">{history.length > 0
          ? <a className="history-link" href="#saved-explorations" aria-label={`Saved explorations (${history.length})`}>Saved <span>{history.length}</span></a>
          : !cloud.configured && <span className="site-tagline">A playground for understanding</span>}
          <AccountControls cloud={cloud} dialogRef={accountDialog} />
        </nav>
      </header>
      <main>
        <section className={compact ? "intro compact" : "intro"} aria-labelledby="intro-title" ref={intro}>
          {!compact && <span className="eyebrow intro-eyebrow">A little curiosity. A new perspective.</span>}
          <h1 id="intro-title">What are you curious about?</h1>
          <p className={compact ? "visually-hidden" : undefined}>Ask a question. Get an explanation you can play with.</p>
          <form onSubmit={(event) => { event.preventDefault(); void explore(question.trim()); }} className="composer">
            <label htmlFor="question" className="visually-hidden">Your question</label>
            <textarea id="question" value={question} maxLength={MAX_QUESTION_LENGTH}
              readOnly={pending} aria-describedby="question-hint"
              onChange={(event) => setQuestion(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder="Why does a longer pendulum swing more slowly?" rows={2} required />
            <div className="composer-actions">
              <p id="question-hint" className="composer-hint">
                <span className="desktop-hint">Enter to explore <span aria-hidden="true">·</span> Shift + Enter for a new line</span>
                <span className="mobile-hint">Big questions welcome.</span>
              </p>
              {pending
                ? <button type="button" ref={cancelButton} onClick={(event) => {
                  // Cancel is replaced by a submit button during this click.
                  event.preventDefault();
                  cancel();
                }}>Cancel request</button>
                : <button type="submit" className="primary" disabled={!question.trim()}>Explore <span aria-hidden="true">↗</span></button>}
            </div>
          </form>
        </section>

        <p role="status" className="status">{message}</p>
        {sharedLoading && <p role="status">Opening shared explanation…</p>}
        {pending && <GenerationPending question={pendingQuestion} />}
        {failure && !pending && <section className="generation-error" role="alert" aria-labelledby="generation-error-title">
          <span className="eyebrow">An unfinished experiment</span>
          <h2 id="generation-error-title">We couldn&apos;t build this explanation.</h2>
          <p className="failed-question">{failure.question}</p>
          <p>{failure.message}</p>
          {failure.diagnosticId && <p className="diagnostic-reference">Error reference: <code>{failure.diagnosticId}</code>
            <button type="button" onClick={async () => {
              try { await navigator.clipboard.writeText(failure.diagnosticId!); setMessage("Error reference copied."); }
              catch { setMessage(`Error reference: ${failure.diagnosticId}`); }
            }}>Copy error reference</button>
          </p>}
          <div className="error-actions">
            <button className="primary" type="button" onClick={() => void explore(failure.question)}>Try again</button>
            {current && <button type="button" onClick={() => {
              setFailure(undefined);
              setQuestion(current.question);
              setMessage("Your previous exploration is back.");
            }}>Back to previous explanation</button>}
          </div>
          <p className="retry-notice">Trying again sends a new request to the model.</p>
        </section>}
        {current && !failure && !pending && <section className="result" aria-labelledby="result-title">
          <h2 id="result-title" className="visually-hidden" tabIndex={-1} ref={resultHeading}>{current.question}</h2>
          <div className="result-topbar">
            <span className="eyebrow">{current.kind === "Saved exploration" ? "Saved exploration" : "Your exploration"}</span>
            <div className="exploration-actions">{cloud.configured && <>
              <button type="button" disabled={cloudBusy || invalidResult === current.id} onClick={() => void accountAction("save")}>Save to account</button>
              <button type="button" disabled={cloudBusy || invalidResult === current.id} onClick={() => void accountAction("share")}>Share snapshot</button>
              <button type="button" disabled={cloudBusy || invalidResult === current.id} aria-pressed={reaction.liked} onClick={() => void likeCurrent()}>{reaction.liked ? "Liked" : "Like"}{reaction.likes > 0 ? ` · ${reaction.likes}` : ""}</button>
            </>}
            {current.kind === "Live exploration" && !cloud.user && <button className="save-exploration" type="button" onClick={saveCurrent}
              disabled={history.some(({ id }) => id === current.id)}>
              {history.some(({ id }) => id === current.id) ? "Saved on this device" : "Save on this device"}
            </button>}</div>
          </div>
          {shareLink && <div className="share-link"><label htmlFor="share-url">Link to this snapshot</label>
            <input id="share-url" readOnly value={shareLink} onFocus={(event) => event.currentTarget.select()} />
            <button type="button" onClick={async () => {
              try { await navigator.clipboard.writeText(shareLink); setMessage("Link copied."); }
              catch { setMessage("Select the link and copy it to share."); }
            }}>Copy link</button>
          </div>}
            <div key={current.viewId ?? current.id}>
              <Renderer response={current.program} library={library}
                initialState={current.state} publishObservability={false}
                onStateUpdate={(values) => {
                  latestState.current = { id: current.id, values };
                }}
                onError={(errors) => reportErrors(current.id, errors)} />
            </div>
          {invalidResult === current?.id && invalidResult && !pending
            && <p className="error" role="status">Part of this exploration could not be displayed.</p>}
          {invalidResult !== current.id && <section className="follow-ups" aria-labelledby="follow-ups-title">
            <div className="section-heading">
              <h3 id="follow-ups-title">Keep exploring</h3>
              <p>A few directions to take your curiosity next.</p>
            </div>
            <ul>
              {followUps.map((suggestion) => <li key={suggestion.question}>
                <button type="button" onClick={() => void explore(suggestion.question)}>
                  <span>{suggestion.label}</span><span aria-hidden="true">↗</span>
                </button>
              </li>)}
            </ul>
            <p className="section-note">Each question creates a new explanation.</p>
          </section>}
        </section>}

        {!compact && <section className="starters" aria-labelledby="starters-title">
          <div className="section-heading">
            <h2 id="starters-title">Start with a little wonder</h2>
            <p>Pick a question. See where it takes you.</p>
          </div>
          <div className="starter-grid">
            {starters.map((starter, index) => <button key={starter.topic} type="button"
              className="starter-question" data-topic={starter.topic} onClick={() => void explore(starter.question)}>
              <span className="starter-meta"><span className="eyebrow">{starter.category}</span><span className="starter-number" aria-hidden="true">0{index + 1}</span></span>
              <strong>{starter.question}</strong>
              <span className="starter-action">Explore this <span aria-hidden="true">↗</span></span>
            </button>)}
          </div>
          <p className="section-note">Starting questions, not prewritten lessons. Each one builds a new explanation.</p>
        </section>}

        {cloud.error && <p className="error" role="status">{cloud.error}</p>}
        {cloud.user && <section id="account-explorations" className="saved-explorations" aria-labelledby="account-history-title">
          <div className="section-heading"><h2 id="account-history-title">Your history</h2>
            <p>Private to your account. Shared links keep the settings you chose when sharing.</p></div>
          <button type="button" disabled={cloud.loading || cloudBusy} onClick={() => void cloud.refreshHistory()}>Refresh history</button>
          {cloud.loading && <p role="status">Loading history…</p>}
          {!cloud.loading && cloud.scenes.length === 0 && <p>Your next explanation will appear here. You can also save an explanation from this browser.</p>}
          <ul>{cloud.scenes.map((entry) => <li key={entry.id}>
            <button type="button" disabled={pending || cloudBusy} onClick={() => reopen(entry, "cloud")}>{entry.title}</button>
            <button type="button" disabled={pending || cloudBusy} aria-label={`Revoke shared links for ${entry.title}`} onClick={async () => {
              setCloudBusy(true);
              try { await cloudRequest(`/api/explorations/${entry.id}/share`, "DELETE"); setShareLink(""); setMessage("Shared links revoked."); }
              catch (error) { setMessage(error instanceof Error ? error.message : "Could not revoke links."); }
              finally { setCloudBusy(false); }
            }}>Revoke links</button>
            <button type="button" disabled={pending || cloudBusy} aria-label={`Delete ${entry.title} from account`} onClick={async () => {
              if (!window.confirm("Delete this explanation from your account? Its shared links will also stop working.")) return;
              setCloudBusy(true);
              try {
                await cloudRequest(`/api/explorations/${entry.id}`, "DELETE");
                if (current?.id === entry.id) { setCurrent(undefined); setShareLink(""); }
                setMessage("Explanation deleted from your account.");
                await cloud.refreshHistory();
              } catch (error) { setMessage(error instanceof Error ? error.message : "Could not delete the explanation."); }
              finally { setCloudBusy(false); }
            }}>Delete</button>
          </li>)}</ul>
          {cloud.next && <button type="button" disabled={cloud.loading} onClick={() => void cloud.refreshHistory(cloud.next!)}>Load older explanations</button>}
        </section>}

        <section id="saved-explorations" className="saved-explorations" aria-labelledby="saved-title" hidden={history.length === 0}>
          <h2 id="saved-title">Saved explorations</h2>
          <p>Pick up where you left off. Saved only in this browser, on this device.</p>
          {history.length > 0 && <>
            <ul>
              {history.map((entry) => <li key={entry.id}>
                <button type="button" disabled={pending} onClick={() => reopen(entry)}>{entry.title}</button>
                {cloud.user && <button type="button" disabled={pending || cloudBusy} aria-label={`Copy ${entry.title} to account`} onClick={async () => {
                  setCloudBusy(true);
                  try { await cloudRequest("/api/explorations", "POST", entry); await cloud.refreshHistory(); setMessage("Copied to your account. The browser copy is still here."); }
                  catch (error) { setMessage(error instanceof Error ? error.message : "Could not copy the explanation."); }
                  finally { setCloudBusy(false); }
                }}>Copy to account</button>}
                <button type="button" aria-label={`Remove ${entry.title}`} disabled={pending} onClick={() =>
                  writeHistory(readHistory(browserHistory()).filter(({ id }) => id !== entry.id), "Saved exploration removed.")
                }>Remove</button>
              </li>)}
            </ul>
            <button type="button" disabled={pending} onClick={() => {
              if (window.confirm("Remove all saved explorations from this browser?"))
                writeHistory([], "Saved explorations cleared.");
            }}>Clear saved explorations</button>
          </>}
        </section>
      </main>
      <footer className="footer"><span>Understanding starts with a question.</span><span>Built with OpenUI Lang</span></footer>
    </>
  );
}
