"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import styles from "./BriefWorkspace.module.css";
import requestFixtures from "../../fixtures/requests.json";
import { createPendingSave, parsePendingSave, PENDING_SAVE_KEY } from "../../lib/briefs/pending-save";
import type { SupabaseConfig } from "../../lib/supabase/config";
import { getSupabaseConfig } from "../../lib/supabase/config";
import { createSupabaseBrowserClient } from "../../lib/supabase/client";
import type { AnalysisResult } from "../../lib/analysis/types";
import { validateAnalysisOutput } from "../../lib/analysis/validation";

const exampleRequest = requestFixtures.find(
  (fixture) => fixture.id === "incomplete-project-request",
)?.request;

type ReviewMode = "empty" | "sample" | "analysis";
type AnalysisProvider = "deterministic" | "openai" | "gemini";

type WorkspaceUser = {
  id: string;
  displayName: string;
};

type SavedBriefSummary = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
};

type BriefWorkspaceProps = {
  initialUser?: WorkspaceUser | null;
};

function getWorkspaceUser(user: {
  id: string;
  email?: string;
  user_metadata?: Record<string, unknown>;
} | null): WorkspaceUser | null {
  if (!user) return null;
  const metadataName = user.user_metadata?.full_name ?? user.user_metadata?.name;
  const displayName =
    typeof metadataName === "string" && metadataName.trim()
      ? metadataName.trim()
      : user.email?.split("@")[0] || "Signed in";
  return { id: user.id, displayName };
}

function isAnalysisProvider(value: string): value is AnalysisProvider {
  return value === "deterministic" || value === "openai" || value === "gemini";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "string"
    ) {
      return body.error;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function BrandMark() {
  return (
    <span className={styles.brandMark} aria-hidden="true">
      B
    </span>
  );
}

function StatusPill({
  children,
  tone,
}: {
  children: ReactNode;
  tone: "confirmed" | "unclear" | "missing";
}) {
  return (
    <span className={`${styles.statusPill} ${styles[tone]}`}>
      <span className={styles.statusDot} aria-hidden="true" />
      {children}
    </span>
  );
}

export function BriefWorkspace({ initialUser = null }: BriefWorkspaceProps) {
  const [request, setRequest] = useState("");
  const [reviewMode, setReviewMode] = useState<ReviewMode>("empty");
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null);
  const [analysisDisclosure, setAnalysisDisclosure] = useState(
    "Deterministic analysis · no hosted AI provider was used.",
  );
  const [selectedProvider, setSelectedProvider] =
    useState<AnalysisProvider>("deterministic");
  const [hostedConsent, setHostedConsent] = useState(false);
  const [unredactedConsent, setUnredactedConsent] = useState(false);
  const [requiresUnredactedConsent, setRequiresUnredactedConsent] = useState(false);
  const [notice, setNotice] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [currentUser, setCurrentUser] = useState<WorkspaceUser | null>(initialUser);
  const supabaseConfig: SupabaseConfig = getSupabaseConfig();
  const [authLoading, setAuthLoading] = useState(
    () => getSupabaseConfig().status === "ready",
  );
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedBriefs, setSavedBriefs] = useState<SavedBriefSummary[]>([]);
  const [savedBriefsOpen, setSavedBriefsOpen] = useState(false);
  const [savedBriefsLoading, setSavedBriefsLoading] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const pendingSaveProcessed = useRef(false);
  const analysisRunId = useRef(0);
  const saveDialogRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!saveDialogOpen || !saveDialogRef.current) return;
    const dialog = saveDialogRef.current;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusableElements = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
    focusableElements()[0]?.focus();

    function trapFocus(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSaveDialogOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = focusableElements();
      if (!focusable.length) {
        event.preventDefault();
        return;
      }
      if (event.shiftKey && document.activeElement === focusable[0]) {
        event.preventDefault();
        focusable[focusable.length - 1]?.focus();
      } else if (!event.shiftKey && document.activeElement === focusable[focusable.length - 1]) {
        event.preventDefault();
        focusable[0]?.focus();
      }
    }

    document.addEventListener("keydown", trapFocus);
    return () => {
      document.removeEventListener("keydown", trapFocus);
      previousFocus?.focus();
    };
  }, [saveDialogOpen]);

  useEffect(() => {
    const config = getSupabaseConfig();
    const authError = new URLSearchParams(window.location.search).get("auth_error");
    if (authError) {
      let storageFailure = false;
      try {
        window.sessionStorage.removeItem(PENDING_SAVE_KEY);
      } catch {
        storageFailure = true;
      }
      const messages: Record<string, string> = {
        google_sign_in_cancelled: "Google sign-in was cancelled. Your request was not saved.",
        missing_auth_code: "Google sign-in did not complete. Your request was not saved.",
        supabase_not_configured: "Sign-in is unavailable because Supabase is not configured.",
        session_exchange_failed: "Sign-in could not be verified. Your request was not saved.",
      };
      const message = storageFailure
        ? "The pending save could not be cleared from this browser session."
        : messages[authError] ?? "Sign-in did not complete. Your request was not saved.";
      window.setTimeout(() => setNotice(message), 0);
      window.history.replaceState({}, "", window.location.pathname);
    }

    if (config.status !== "ready") {
      return;
    }

    const supabase = createSupabaseBrowserClient(config);
    async function resumePendingSave() {
      if (pendingSaveProcessed.current) return;
      let raw: string | null;
      try {
        raw = window.sessionStorage.getItem(PENDING_SAVE_KEY);
      } catch {
        setNotice("This browser could not access the pending save. Please save again.");
        pendingSaveProcessed.current = true;
        return;
      }
      if (!raw) {
        pendingSaveProcessed.current = true;
        return;
      }

      const pending = parsePendingSave(raw);
      if (pending.status !== "valid") {
        try {
          window.sessionStorage.removeItem(PENDING_SAVE_KEY);
        } catch {
          setNotice("The expired pending save could not be cleared from this browser session.");
          pendingSaveProcessed.current = true;
          return;
        }
        setNotice(
          pending.status === "expired"
            ? "The pending save expired after 10 minutes. Your request was not saved."
            : "The pending save was invalid and has been discarded.",
        );
        pendingSaveProcessed.current = true;
        return;
      }

      pendingSaveProcessed.current = true;
      setIsSaving(true);
      try {
        const response = await fetch("/api/briefs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: pending.value.id,
            sourceText: pending.value.sourceText,
            title: pending.value.title,
          }),
        });
        if (!response.ok) {
          setNotice(await readApiError(response, "The brief could not be saved."));
          return;
        }
        let pendingCopyRemains = false;
        try {
          window.sessionStorage.removeItem(PENDING_SAVE_KEY);
        } catch {
          pendingCopyRemains = true;
        }
        setRequest(pending.value.sourceText);
        setReviewMode("empty");
        setNotice(
          pendingCopyRemains
            ? "Your brief was saved, but the temporary browser copy could not be cleared."
            : "Your brief was saved to your account.",
        );
        setSavedBriefsOpen(true);
      } catch {
        setNotice("The brief could not be saved because the server could not be reached.");
      } finally {
        setIsSaving(false);
      }
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = getWorkspaceUser(session?.user ?? null);
      setCurrentUser(user);
      setAuthLoading(false);
      if (user) void resumePendingSave();
    });

    void supabase.auth.getUser().then(({ data, error }) => {
      const user = getWorkspaceUser(data.user);
      setCurrentUser(user);
      setAuthLoading(false);
      if (user) void resumePendingSave();
      if (error && error.name !== "AuthSessionMissingError") {
        setNotice("Your sign-in could not be verified. Refresh and try again.");
      }
    }).catch(() => {
      setAuthLoading(false);
      setNotice("Your sign-in could not be verified. Refresh and try again.");
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!savedBriefsOpen || !currentUser) return;
    let cancelled = false;
    void Promise.resolve()
      .then(() => {
        if (cancelled) return undefined;
        setSavedBriefsLoading(true);
        return fetch("/api/briefs");
      })
      .then(async (response) => {
        if (!response) return undefined;
        if (!response.ok) {
          throw new Error(
            await readApiError(response, "Could not load saved briefs."),
          );
        }
        return (await response.json()) as { briefs: SavedBriefSummary[] };
      })
      .then((result) => {
        if (!cancelled && result) setSavedBriefs(result.briefs);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setNotice(
            error instanceof Error
              ? error.message
              : "Could not load saved briefs. Please try again.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setSavedBriefsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [savedBriefsOpen, currentUser]);

  function loadExample() {
    analysisRunId.current += 1;
    setIsLoading(false);
    setRequest(exampleRequest ?? "");
    setAnalysisResult(null);
    setAnalysisDisclosure("Deterministic analysis · no hosted AI provider was used.");
    setReviewMode("sample");
    setNotice("");
    setHostedConsent(false);
    setUnredactedConsent(false);
    setRequiresUnredactedConsent(false);
  }

  function handleRequestChange(value: string) {
    analysisRunId.current += 1;
    setIsLoading(false);
    setRequest(value);
    setAnalysisResult(null);
    setAnalysisDisclosure("Deterministic analysis · no hosted AI provider was used.");
    setReviewMode("empty");
    setNotice("");
    setHostedConsent(false);
    setUnredactedConsent(false);
    setRequiresUnredactedConsent(false);
  }

  async function handleAnalyze() {
    if (!request.trim()) {
      setNotice("Paste a project request before starting a review.");
      return;
    }
    if (selectedProvider !== "deterministic" && !hostedConsent) {
      setNotice(
        `Confirm that you want to send this request to ${selectedProvider === "openai" ? "OpenAI" : "Gemini"} before starting Hosted AI.`,
      );
      return;
    }

    const runId = ++analysisRunId.current;
    const sourceText = request;
    setIsLoading(true);
    setAnalysisResult(null);
    setReviewMode("empty");
    setNotice("");
    try {
      const isHosted = selectedProvider !== "deterministic";
      const response = await fetch(
        isHosted ? "/api/hosted-analyze" : "/api/analyze",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            isHosted
              ? {
                  sourceText,
                  provider: selectedProvider,
                  hostedConsent,
                  unredactedConsent,
                }
              : { sourceText },
          ),
        },
      );
      if (runId !== analysisRunId.current) return;
      if (response.status === 428) {
        const body: unknown = await response.json();
        if (
          typeof body === "object" &&
          body !== null &&
          "requiresAdditionalConsent" in body &&
          body.requiresAdditionalConsent === true
        ) {
          setRequiresUnredactedConsent(true);
          setNotice(
            "The PII scanner is unavailable. You can explicitly allow this provider to receive the original, unredacted request, or cancel and use deterministic analysis.",
          );
          return;
        }
      }
      if (!response.ok) {
        setNotice(
          await readApiError(response, "The request could not be analyzed."),
        );
        return;
      }
      const body: unknown = await response.json();
      if (runId !== analysisRunId.current) return;
      if (
        typeof body !== "object" ||
        body === null ||
        !("analysis" in body)
      ) {
        setNotice("The analysis response was invalid. Please try again.");
        return;
      }
      const checked = validateAnalysisOutput(body.analysis, sourceText);
      if (!checked.valid) {
        setNotice("The analysis response failed validation. Please try again.");
        return;
      }
      setAnalysisResult(checked.value);
      setRequiresUnredactedConsent(false);
      const responseRecord: Record<string, unknown> = isRecord(body) ? body : {};
      if (responseRecord.mode === "hosted") {
        const providerName = responseRecord.provider === "openai" ? "OpenAI" : "Gemini";
        setAnalysisDisclosure(
          responseRecord.disclosure === "unredacted"
            ? `Unredacted request sent to ${providerName} with your additional consent.`
            : `Hosted analysis sent to ${providerName} after best-effort PII redaction.`,
        );
      } else if (responseRecord.mode === "deterministic-fallback") {
        setAnalysisDisclosure(
          typeof responseRecord.notice === "string"
            ? responseRecord.notice
            : "Hosted AI was unavailable; deterministic analysis was used.",
        );
      } else {
        setAnalysisDisclosure("Deterministic analysis · no hosted AI provider was used.");
      }
      setReviewMode("analysis");
      if (typeof responseRecord.notice === "string") {
        setNotice(responseRecord.notice);
      }
      if (checked.warnings.length) {
        setNotice(
          "Some findings could not be verified and were downgraded to Unclear.",
        );
      }
    } catch {
      if (runId === analysisRunId.current) {
        setNotice("The request could not be analyzed because the server could not be reached.");
      }
    } finally {
      if (runId === analysisRunId.current) setIsLoading(false);
    }
  }

  function handleSave() {
    if (!request.trim()) {
      setNotice("Paste a project request before saving a brief.");
      setSaveDialogOpen(false);
      return;
    }
    setNotice("");
    setSaveDialogOpen(true);
  }

  async function saveBrief() {
    if (!currentUser) return;
    setIsSaving(true);
    try {
      const id = crypto.randomUUID();
      const response = await fetch("/api/briefs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          sourceText: request,
          title: request.split(/\r?\n/, 1)[0]?.trim().slice(0, 120) || "Untitled brief",
        }),
      });
      if (!response.ok) {
        setNotice(await readApiError(response, "The brief could not be saved."));
        return;
      }
      setSaveDialogOpen(false);
      setNotice("Your brief was saved to your account.");
      setSavedBriefsOpen(true);
    } catch {
      setNotice("The brief could not be saved because the server could not be reached.");
    } finally {
      setIsSaving(false);
    }
  }

  async function continueWithGoogle() {
    if (supabaseConfig.status !== "ready") {
      setNotice("Google sign-in is unavailable until Supabase is configured.");
      return;
    }
    if (!request.trim()) {
      setNotice("Paste a project request before saving a brief.");
      setSaveDialogOpen(false);
      return;
    }

    try {
      const pending = createPendingSave({
        id: crypto.randomUUID(),
        sourceText: request,
        title:
          request.split(/\r?\n/, 1)[0]?.trim().slice(0, 120) || "Untitled brief",
      });
      window.sessionStorage.setItem(PENDING_SAVE_KEY, JSON.stringify(pending));
    } catch {
      setNotice("This browser could not temporarily hold the request for sign-in. Nothing was uploaded.");
      return;
    }

    let signInFailed = false;
    try {
      const supabase = createSupabaseBrowserClient(supabaseConfig);
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=%2F`,
        },
      });
      signInFailed = Boolean(error);
    } catch {
      signInFailed = true;
    }
    if (signInFailed) {
      try {
        window.sessionStorage.removeItem(PENDING_SAVE_KEY);
      } catch {
        setNotice("Sign-in failed and the temporary browser copy could not be cleared.");
        return;
      }
      setNotice("Google sign-in could not be started. Your request was not uploaded.");
    }
  }

  async function loadSavedBrief(id: string) {
    try {
      const response = await fetch(`/api/briefs/${id}`);
      if (!response.ok) {
        setNotice(await readApiError(response, "The saved brief could not be loaded."));
        return;
      }
      const result = (await response.json()) as {
        brief: { source_text: string };
      };
      analysisRunId.current += 1;
      setIsLoading(false);
      setRequest(result.brief.source_text);
      setAnalysisResult(null);
      setReviewMode("empty");
      setSavedBriefsOpen(false);
      setNotice("Saved request loaded. Review it before sharing.");
    } catch {
      setNotice("The saved brief could not be loaded because the server could not be reached.");
    }
  }

  async function deleteSavedBrief(id: string) {
    if (!window.confirm("Delete this saved brief? This cannot be undone.")) return;
    try {
      const response = await fetch(`/api/briefs/${id}`, { method: "DELETE" });
      if (!response.ok) {
        setNotice(await readApiError(response, "The saved brief could not be deleted."));
        return;
      }
      setSavedBriefs((briefs) => briefs.filter((brief) => brief.id !== id));
      setNotice("Saved brief deleted.");
    } catch {
      setNotice("The saved brief could not be deleted because the server could not be reached.");
    }
  }

  async function deleteAccount() {
    if (
      !window.confirm(
        "Delete your account and all saved briefs? This cannot be undone.",
      )
    ) {
      return;
    }
    setIsDeletingAccount(true);
    try {
      const response = await fetch("/api/account", { method: "DELETE" });
      if (!response.ok) {
        setNotice(await readApiError(response, "Your account could not be deleted."));
        return;
      }
      setCurrentUser(null);
      setSavedBriefs([]);
      setSavedBriefsOpen(false);
      setNotice("Your account and saved briefs were deleted.");
    } catch {
      setNotice("Your account could not be deleted because the server could not be reached.");
    } finally {
      setIsDeletingAccount(false);
    }
  }

  async function signOut() {
    if (supabaseConfig.status !== "ready") return;
    try {
      const { error } = await createSupabaseBrowserClient(supabaseConfig).auth.signOut();
      if (error) {
        setNotice("You could not be signed out. Please try again.");
        return;
      }
      setCurrentUser(null);
      setSavedBriefs([]);
      setSavedBriefsOpen(false);
      setNotice("You are signed out.");
    } catch {
      setNotice("You could not be signed out. Please try again.");
    }
  }

  return (
    <div className={styles.appShell}>
      <header className={styles.topbar}>
        <Link className={styles.brand} href="/" aria-label="BriefReady home">
          <BrandMark />
          <span>BriefReady</span>
        </Link>
        <span className={styles.topbarDivider} aria-hidden="true" />
        <span className={styles.workspaceLabel}>Brief workspace</span>
        <div className={styles.topbarActions}>
          <span className={styles.guestBadge}>
            {currentUser ? (
          <span className={styles.avatar} aria-hidden="true">
            {currentUser.displayName.slice(0, 1).toUpperCase()}
          </span>
            ) : (
          <span className={styles.guestDot} aria-hidden="true" />
            )}
            {authLoading ? "Checking sign-in…" : currentUser?.displayName ?? "Guest session"}
          </span>
          {currentUser && (
            <>
              <button
                className={styles.textAction}
                type="button"
                onClick={() => setSavedBriefsOpen((open) => !open)}
              >
                Saved briefs
              </button>
              <button className={styles.textAction} type="button" onClick={() => void signOut()}>
                Sign out
              </button>
            </>
          )}
          <button
            className={styles.saveButton}
            type="button"
            onClick={() => void handleSave()}
          >
            Save brief
          </button>
        </div>
      </header>

      <main className={styles.main}>
        <section className={styles.intro}>
          <div className={styles.eyebrow}>
            <span className={styles.eyebrowMark} aria-hidden="true" />
            FROM REQUEST TO READY
          </div>
          <div className={styles.introContent}>
            <div>
              <h1>Get clear on the work before it starts.</h1>
              <p>
                Turn a project request into a brief you can review, question,
                and share with confidence.
              </p>
            </div>
            <button
              className={styles.exampleButton}
              type="button"
              onClick={loadExample}
            >
              <span aria-hidden="true">↗</span>
              Load example
            </button>
          </div>
        </section>

        {notice && (
          <div className={styles.notice} role="status">
            <span>{notice}</span>
            <button
              className={styles.noticeClose}
              type="button"
              aria-label="Dismiss notice"
              onClick={() => setNotice("")}
            >
              ×
            </button>
          </div>
        )}

        {savedBriefsOpen && currentUser && (
          <section className={styles.savedPanel} aria-labelledby="saved-briefs-title">
            <div className={styles.savedPanelHeader}>
              <div>
                <h2 id="saved-briefs-title">Your saved briefs</h2>
                <p>Only you can access your 50 most recently updated saved requests.</p>
              </div>
              <button
                className={styles.noticeClose}
                type="button"
                aria-label="Close saved briefs"
                onClick={() => setSavedBriefsOpen(false)}
              >
                ×
              </button>
            </div>
            {savedBriefsLoading ? (
              <p className={styles.savedEmpty}>Loading saved briefs…</p>
            ) : savedBriefs.length ? (
              <ul className={styles.savedList}>
                {savedBriefs.map((brief) => (
                  <li className={styles.savedItem} key={brief.id}>
                    <button
                      className={styles.savedBriefTitle}
                      type="button"
                      onClick={() => void loadSavedBrief(brief.id)}
                    >
                      {brief.title}
                    </button>
                    <span>{new Date(brief.updated_at).toLocaleDateString()}</span>
                    <button
                      className={styles.clearButton}
                      type="button"
                      onClick={() => void deleteSavedBrief(brief.id)}
                    >
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.savedEmpty}>No saved briefs yet.</p>
            )}
            <button
              className={styles.deleteAccountButton}
              type="button"
              onClick={() => void deleteAccount()}
              disabled={isDeletingAccount}
            >
              {isDeletingAccount ? "Deleting account…" : "Delete account and saved briefs"}
            </button>
          </section>
        )}

        <section className={styles.workspace} aria-label="Brief review workspace">
          <article className={styles.panel} aria-labelledby="source-title">
            <div className={styles.panelHeader}>
              <div className={styles.panelHeading}>
                <span className={styles.stepNumber}>01</span>
                <div>
                  <h2 id="source-title">Original request</h2>
                  <p>Keep the source close to every decision.</p>
                </div>
              </div>
              <span className={styles.panelMeta}>
                {request.length.toLocaleString()} chars
              </span>
            </div>

            <label className={styles.srOnly} htmlFor="project-request">
              Paste a project request
            </label>
            <textarea
              id="project-request"
              className={styles.requestInput}
              value={request}
              onChange={(event) => handleRequestChange(event.target.value)}
              placeholder="Paste a client message, email, or project request…"
              spellCheck
            />

            <div className={styles.providerControls}>
              <label className={styles.providerSelectLabel} htmlFor="analysis-provider">
                Analysis method
                <select
                  id="analysis-provider"
                  className={styles.providerSelect}
                  value={selectedProvider}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (!isAnalysisProvider(value)) return;
                    analysisRunId.current += 1;
                    setIsLoading(false);
                    setAnalysisResult(null);
                    setReviewMode("empty");
                    setAnalysisDisclosure(
                      "Deterministic analysis · no hosted AI provider was used.",
                    );
                    setSelectedProvider(value);
                    setHostedConsent(false);
                    setUnredactedConsent(false);
                    setRequiresUnredactedConsent(false);
                    setNotice("");
                  }}
                >
                  <option value="deterministic">Deterministic · no hosted AI</option>
                  <option value="openai">Hosted AI · OpenAI</option>
                  <option value="gemini">Hosted AI · Gemini</option>
                </select>
              </label>
              {selectedProvider !== "deterministic" && (
                <div className={styles.consentGroup}>
                  <label className={styles.consentLabel}>
                    <input
                      type="checkbox"
                      checked={hostedConsent}
                      onChange={(event) => {
                        setHostedConsent(event.target.checked);
                        if (!event.target.checked) setUnredactedConsent(false);
                      }}
                    />
                    <span>
                      I consent to sending this request to{" "}
                      {selectedProvider === "openai" ? "OpenAI" : "Google Gemini"}.
                      BriefReady attempts best-effort PII detection and redaction;
                      it is not guaranteed and there is no redaction preview.
                    </span>
                  </label>
                  {requiresUnredactedConsent && (
                    <label className={styles.consentLabel}>
                      <input
                        type="checkbox"
                        checked={unredactedConsent}
                        disabled={!hostedConsent}
                        onChange={(event) => setUnredactedConsent(event.target.checked)}
                      />
                      <span>
                        The PII scanner is unavailable. I explicitly consent to
                        sending the original, unredacted request to this provider.
                      </span>
                    </label>
                  )}
                </div>
              )}
            </div>

            <div className={styles.sourceFooter}>
              <span className={styles.privacyNote}>
                <span className={styles.lockIcon} aria-hidden="true">
                  ◈
                </span>
                Temporary draft · Not saved
              </span>
              <button
                className={styles.clearButton}
                type="button"
                onClick={() => {
                  handleRequestChange("");
                }}
                disabled={!request}
              >
                Clear
              </button>
            </div>

            <div className={styles.analyzeRow}>
              <div className={styles.engineNote}>
                <span className={styles.engineDot} aria-hidden="true" />
                Deterministic checks · no hosted AI
              </div>
              <button
                className={styles.analyzeButton}
                type="button"
                onClick={() => void handleAnalyze()}
                disabled={isLoading}
              >
                {isLoading ? (
                  <>
                    <span className={styles.spinner} aria-hidden="true" />
                    Preparing…
                  </>
                ) : (
                  <>
                    {selectedProvider === "deterministic"
                      ? "Review request"
                      : "Review with Hosted AI"}
                    <span aria-hidden="true">→</span>
                  </>
                )}
              </button>
            </div>
            {notice && (
              <p className={styles.noticeInline} role="alert">
                {notice}
              </p>
            )}
          </article>

          <article className={`${styles.panel} ${styles.resultsPanel}`}>
            <div className={styles.panelHeader}>
              <div className={styles.panelHeading}>
                <span className={styles.stepNumber}>02</span>
                <div>
                  <h2 id="review-title">Brief review</h2>
                  <p>Evidence first. Assumptions stay visible.</p>
                </div>
              </div>
              {reviewMode === "sample" && (
                <span className={styles.sampleBadge}>Illustrative sample</span>
              )}
            </div>

            {reviewMode === "sample" ? (
              <SampleReview />
            ) : reviewMode === "analysis" && analysisResult ? (
              <AnalysisReview
                result={analysisResult}
                disclosure={analysisDisclosure}
              />
            ) : (
              <div className={styles.emptyReview}>
                <div className={styles.emptyGlyph} aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
                <h3>Your review will appear here</h3>
                <p>
                  Confirmed details, unclear language, missing fields, and
                  client questions will stay linked to the original request.
                </p>
                <button
                  className={styles.textAction}
                  type="button"
                  onClick={loadExample}
                >
                  See an example review <span aria-hidden="true">→</span>
                </button>
              </div>
            )}
          </article>
        </section>

        <footer className={styles.footer}>
          <span>Review every detail before sharing a brief.</span>
          <span className={styles.footerRight}>
            <span className={styles.footerIndicator} aria-hidden="true" />
            Example data is illustrative
          </span>
        </footer>
      </main>

      {saveDialogOpen && (
        <div className={styles.modalBackdrop}>
          <section
            className={styles.saveDialog}
            ref={saveDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="save-dialog-title"
            aria-describedby="save-dialog-description"
          >
            <button
              className={styles.noticeClose}
              type="button"
              aria-label="Close save dialog"
              onClick={() => setSaveDialogOpen(false)}
            >
              ×
            </button>
            <h2 id="save-dialog-title">
              {currentUser ? "Save this brief?" : "Sign in to save your brief"}
            </h2>
            {currentUser ? (
              <>
                <p id="save-dialog-description">
                  This request will be uploaded to your BriefReady account and
                  only you can access it.
                </p>
                <div className={styles.dialogActions}>
                  <button
                    className={styles.clearButton}
                    type="button"
                    onClick={() => setSaveDialogOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    className={styles.saveButton}
                    type="button"
                    onClick={() => void saveBrief()}
                    disabled={isSaving}
                  >
                    {isSaving ? "Saving…" : "Save to account"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p id="save-dialog-description">
                  Your request is temporary and is not uploaded until you
                  approve the save after signing in. To complete Google sign-in,
                  the request will be held in this browser session for up to 10
                  minutes, then cleared after save, cancellation, or expiry.
                </p>
                {supabaseConfig.status !== "ready" && (
                  <p className={styles.dialogWarning}>
                    {supabaseConfig.status === "invalid"
                      ? supabaseConfig.message
                      : "Google sign-in is unavailable until Supabase is configured."}
                  </p>
                )}
                <div className={styles.dialogActions}>
                  <button
                    className={styles.clearButton}
                    type="button"
                    onClick={() => setSaveDialogOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    className={styles.saveButton}
                    type="button"
                    onClick={() => void continueWithGoogle()}
                    disabled={supabaseConfig.status !== "ready"}
                  >
                    Continue with Google
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function SampleReview() {
  return (
    <div className={styles.sampleContent} aria-labelledby="review-title">
      <div className={styles.previewCallout}>
        <span className={styles.previewIcon} aria-hidden="true">
          i
        </span>
        Sample display only — this is not generated analysis.
      </div>

      <section className={styles.reviewSection} aria-labelledby="details-heading">
        <div className={styles.sectionTitle}>
          <h3 id="details-heading">Extracted details</h3>
          <span>2 items</span>
        </div>

        <div className={styles.finding}>
          <div className={styles.findingTopline}>
            <StatusPill tone="confirmed">Confirmed</StatusPill>
            <span className={styles.category}>Deliverable</span>
          </div>
          <p className={styles.findingText}>Create a website</p>
          <blockquote className={styles.citation}>
            “Build a modern <mark>website</mark> quickly.”
          </blockquote>
        </div>

        <div className={styles.finding}>
          <div className={styles.findingTopline}>
            <StatusPill tone="unclear">Unclear</StatusPill>
            <span className={styles.category}>Quality expectation</span>
          </div>
          <p className={styles.findingText}>
            “Modern” needs a shared definition.
          </p>
          <blockquote className={styles.citation}>
            “Build a <mark>modern</mark> website quickly.”
          </blockquote>
        </div>
      </section>

      <section className={styles.reviewSection} aria-labelledby="missing-heading">
        <div className={styles.sectionTitle}>
          <h3 id="missing-heading">Missing details</h3>
          <span>4 fields</span>
        </div>
        <div className={styles.missingList}>
          {["Pages & features", "Content owner", "Target audience", "Deadline"].map(
            (field) => (
              <div className={styles.missingItem} key={field}>
                <StatusPill tone="missing">Missing</StatusPill>
                <span>{field}</span>
              </div>
            ),
          )}
        </div>
      </section>

      <section className={styles.reviewSection} aria-labelledby="questions-heading">
        <div className={styles.sectionTitle}>
          <h3 id="questions-heading">Ask the client</h3>
          <span>Prioritized</span>
        </div>
        <ol className={styles.questionList}>
          <li>
            <span className={styles.priority}>01</span>
            <span>Which pages and features should the website include?</span>
          </li>
          <li>
            <span className={styles.priority}>02</span>
            <span>When do you need the first version and final delivery?</span>
          </li>
        </ol>
      </section>
      <p className={styles.reviewHint}>
        <span aria-hidden="true">↳</span>
        Edit or remove any item before sharing.
      </p>
    </div>
  );
}

function AnalysisReview({
  result,
  disclosure,
}: {
  result: AnalysisResult;
  disclosure: string;
}) {
  const missingCount = result.findings.filter(
    (finding) => finding.status === "missing",
  ).length;

  return (
    <div className={styles.sampleContent} aria-labelledby="review-title">
      <div className={styles.previewCallout}>
        <span className={styles.previewIcon} aria-hidden="true">
          i
        </span>
        {disclosure}
      </div>

      <section className={styles.reviewSection} aria-labelledby="details-heading">
        <div className={styles.sectionTitle}>
          <h3 id="details-heading">Extracted details</h3>
          <span>{result.findings.length} items</span>
        </div>
        {result.findings.map((finding, index) => (
          <div className={styles.finding} key={`${finding.category}-${index}`}>
            <div className={styles.findingTopline}>
              <StatusPill tone={finding.status}>{finding.status}</StatusPill>
              <span className={styles.category}>{finding.category}</span>
            </div>
            <p className={styles.findingText}>{finding.content}</p>
            {finding.citations.map((citation) => (
              <blockquote
                className={styles.citation}
                key={`${citation.start}-${citation.end}`}
              >
                “{citation.quote}”
              </blockquote>
            ))}
          </div>
        ))}
      </section>

      <section className={styles.reviewSection} aria-labelledby="missing-heading">
        <div className={styles.sectionTitle}>
          <h3 id="missing-heading">Missing details</h3>
          <span>{missingCount} fields</span>
        </div>
        {missingCount ? (
          <div className={styles.missingList}>
            {result.findings
              .filter((finding) => finding.status === "missing")
              .map((finding, index) => (
                <div
                  className={styles.missingItem}
                  key={`${finding.category}-${index}`}
                >
                  <StatusPill tone="missing">Missing</StatusPill>
                  <span>{finding.category}</span>
                </div>
              ))}
          </div>
        ) : (
          <p className={styles.findingText}>No missing fields were detected.</p>
        )}
      </section>

      <section className={styles.reviewSection} aria-labelledby="questions-heading">
        <div className={styles.sectionTitle}>
          <h3 id="questions-heading">Ask the client</h3>
          <span>Prioritized</span>
        </div>
        {result.questions.length ? (
          <ol className={styles.questionList}>
            {result.questions.map((question, index) => (
              <li key={`${question.priority}-${question.text}`}>
                <span className={styles.priority}>
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span>{question.text}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className={styles.findingText}>No follow-up questions were generated.</p>
        )}
      </section>
      <p className={styles.reviewHint}>
        <span aria-hidden="true">↳</span>
        Deterministic checks are limited; verify every finding and citation.
      </p>
    </div>
  );
}
