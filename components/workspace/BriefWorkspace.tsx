"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import styles from "./BriefWorkspace.module.css";
import requestFixtures from "../../fixtures/requests.json";

const exampleRequest = requestFixtures.find(
  (fixture) => fixture.id === "incomplete-project-request",
)?.request;

type ReviewMode = "empty" | "sample";

type BriefWorkspaceProps = {
  currentUser?: { displayName: string } | null;
};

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

export function BriefWorkspace({ currentUser = null }: BriefWorkspaceProps) {
  const [request, setRequest] = useState("");
  const [reviewMode, setReviewMode] = useState<ReviewMode>("empty");
  const [notice, setNotice] = useState("");
  const [saveNotice, setSaveNotice] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const timeoutRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
    },
    [],
  );

  function loadExample() {
    setRequest(exampleRequest ?? "");
    setReviewMode("sample");
    setNotice("");
  }

  function handleRequestChange(value: string) {
    setRequest(value);
    setReviewMode("empty");
    setNotice("");
  }

  function handleAnalyze() {
    setSaveNotice(false);
    if (!request.trim()) {
      setNotice("Paste a project request before starting a review.");
      return;
    }

    setIsLoading(true);
    setNotice("");
    timeoutRef.current = window.setTimeout(() => {
      setIsLoading(false);
      setNotice(
        "The analysis service is not connected yet. No text was processed or saved.",
      );
    }, 450);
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
            {currentUser?.displayName ?? "Guest session"}
          </span>
          <button
            className={styles.saveButton}
            type="button"
            onClick={() => {
              setSaveNotice(true);
              setNotice("");
            }}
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

        {saveNotice && (
          <div className={styles.notice} role="status">
            <span>
              {currentUser
                ? "Brief saving is not connected yet. This draft is temporary and will be lost when you close the site."
                : "Saving and Google sign-in are not connected yet. This draft is temporary and will be lost when you close the site."}
            </span>
            <button
              className={styles.noticeClose}
              type="button"
              aria-label="Dismiss save notice"
              onClick={() => setSaveNotice(false)}
            >
              ×
            </button>
          </div>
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
                  setSaveNotice(false);
                }}
                disabled={!request}
              >
                Clear
              </button>
            </div>

            <div className={styles.analyzeRow}>
              <div className={styles.engineNote}>
                <span className={styles.engineDot} aria-hidden="true" />
                Analysis engine setup in progress
              </div>
              <button
                className={styles.analyzeButton}
                type="button"
                onClick={handleAnalyze}
                disabled={isLoading}
              >
                {isLoading ? (
                  <>
                    <span className={styles.spinner} aria-hidden="true" />
                    Preparing…
                  </>
                ) : (
                  <>
                    Review request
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
