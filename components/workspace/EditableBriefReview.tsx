"use client";

import { useState, type ReactNode } from "react";
import styles from "./BriefWorkspace.module.css";
import type { AnalysisQuestion, AnalysisResult, FindingStatus } from "../../lib/analysis/types";
import {
  buildExportFilename,
  createEditableBrief,
  deriveBriefTitle,
  formatBriefAsPlainText,
  sortQuestionsByPriority,
  type EditableFinding,
  type EditableQuestion,
} from "../../lib/briefs/export";

type EditableBriefReviewProps = {
  result: AnalysisResult;
  sourceText: string;
  disclosure: string;
  initialTitle?: string;
  onDraftChange?: (draft: { title: string; analysis: AnalysisResult }) => void;
  onStatusPill: (tone: FindingStatus, children: ReactNode) => ReactNode;
};

function toAnalysisPayload(
  findings: EditableFinding[],
  questions: EditableQuestion[],
): AnalysisResult {
  return {
    findings: findings.map((finding) => ({
      category: finding.category,
      content: finding.content,
      status: finding.status,
      citations:
        finding.status === "missing"
          ? []
          : finding.citations.map((citation) => ({
              quote: citation.quote,
              start: citation.start,
              end: citation.end,
            })),
    })),
    questions: sortQuestionsByPriority(questions).map((question) => ({
      text: question.text,
      priority: question.priority,
    })),
  };
}

type FindingDraft = {
  category: string;
  content: string;
  status: FindingStatus;
};

type QuestionDraft = {
  text: string;
  priority: AnalysisQuestion["priority"];
};

function createItemId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isFindingStatus(value: string): value is FindingStatus {
  return value === "confirmed" || value === "unclear" || value === "missing";
}

function isPriority(value: string): value is "1" | "2" | "3" {
  return value === "1" || value === "2" || value === "3";
}

export function EditableBriefReview({
  result,
  sourceText,
  disclosure,
  initialTitle,
  onDraftChange,
  onStatusPill,
}: EditableBriefReviewProps) {
  const [findings, setFindings] = useState<EditableFinding[]>(
    () => createEditableBrief(result).findings,
  );
  const [questions, setQuestions] = useState<EditableQuestion[]>(
    () => createEditableBrief(result).questions,
  );
  const [briefTitle, setBriefTitle] = useState(() =>
    deriveBriefTitle(sourceText, initialTitle),
  );
  const [hasEdits, setHasEdits] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const [editingFindingId, setEditingFindingId] = useState<string | null>(null);
  const [findingDraft, setFindingDraft] = useState<FindingDraft>({
    category: "",
    content: "",
    status: "unclear",
  });
  const [addingFinding, setAddingFinding] = useState(false);
  const [newFinding, setNewFinding] = useState<FindingDraft>({
    category: "",
    content: "",
    status: "unclear",
  });

  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [questionDraft, setQuestionDraft] = useState<QuestionDraft>({
    text: "",
    priority: 2,
  });
  const [addingQuestion, setAddingQuestion] = useState(false);
  const [newQuestion, setNewQuestion] = useState<QuestionDraft>({
    text: "",
    priority: 2,
  });

  const confirmedCount = findings.filter((finding) => finding.status === "confirmed").length;
  const unclearCount = findings.filter((finding) => finding.status === "unclear").length;
  const missingFindings = findings.filter((finding) => finding.status === "missing");

  function clearFeedback() {
    setFeedback("");
    setErrorMessage("");
  }

  function emitDraftChange(
    nextTitle: string,
    nextFindings: EditableFinding[],
    nextQuestions: EditableQuestion[],
  ) {
    onDraftChange?.({
      title: deriveBriefTitle(sourceText, nextTitle),
      analysis: toAnalysisPayload(nextFindings, nextQuestions),
    });
  }

  function startEditFinding(finding: EditableFinding) {
    clearFeedback();
    setAddingFinding(false);
    setEditingFindingId(finding.id);
    setFindingDraft({
      category: finding.category,
      content: finding.content,
      status: finding.status,
    });
  }

  function saveFindingEdit(id: string) {
    const category = findingDraft.category.trim();
    const content = findingDraft.content.trim();
    if (!category || !content) {
      setErrorMessage("Enter both a category and detail text before saving.");
      return;
    }
    const nextFindings = findings.map((finding) =>
      finding.id === id
        ? {
            ...finding,
            category,
            content,
            status: findingDraft.status,
            edited: true,
          }
        : finding,
    );
    setFindings(nextFindings);
    emitDraftChange(briefTitle, nextFindings, questions);
    setEditingFindingId(null);
    setHasEdits(true);
    setErrorMessage("");
    setFeedback("Finding updated. Source citations remain linked where applicable.");
  }

  function removeFinding(finding: EditableFinding) {
    const nextFindings = findings.filter((item) => item.id !== finding.id);
    setFindings(nextFindings);
    emitDraftChange(briefTitle, nextFindings, questions);
    if (editingFindingId === finding.id) setEditingFindingId(null);
    setHasEdits(true);
    setErrorMessage("");
    setFeedback(`Removed “${finding.category}”.`);
  }

  function saveNewFinding() {
    const category = newFinding.category.trim();
    const content = newFinding.content.trim();
    if (!category || !content) {
      setErrorMessage("Enter both a category and detail text to add a finding.");
      return;
    }
    const nextFindings: EditableFinding[] = [
      ...findings,
      {
        id: createItemId("finding"),
        category,
        content,
        status: newFinding.status,
        citations: [],
        added: true,
      },
    ];
    setFindings(nextFindings);
    emitDraftChange(briefTitle, nextFindings, questions);
    setNewFinding({ category: "", content: "", status: "unclear" });
    setAddingFinding(false);
    setHasEdits(true);
    setErrorMessage("");
    setFeedback(`Added “${category}” to the brief.`);
  }

  function startEditQuestion(question: EditableQuestion) {
    clearFeedback();
    setAddingQuestion(false);
    setEditingQuestionId(question.id);
    setQuestionDraft({ text: question.text, priority: question.priority });
  }

  function saveQuestionEdit(id: string) {
    const text = questionDraft.text.trim();
    if (!text) {
      setErrorMessage("Enter question text before saving.");
      return;
    }
    const nextQuestions = sortQuestionsByPriority(
      questions.map((question) =>
        question.id === id
          ? {
              ...question,
              text,
              priority: questionDraft.priority,
              edited: true,
            }
          : question,
      ),
    );
    setQuestions(nextQuestions);
    emitDraftChange(briefTitle, findings, nextQuestions);
    setEditingQuestionId(null);
    setHasEdits(true);
    setErrorMessage("");
    setFeedback("Question updated.");
  }

  function changeQuestionPriority(id: string, value: string) {
    if (!isPriority(value)) return;
    const priority = Number(value) as AnalysisQuestion["priority"];
    const nextQuestions = sortQuestionsByPriority(
      questions.map((question) =>
        question.id === id ? { ...question, priority, edited: true } : question,
      ),
    );
    setQuestions(nextQuestions);
    emitDraftChange(briefTitle, findings, nextQuestions);
    setHasEdits(true);
    setErrorMessage("");
    setFeedback(`Question priority set to P${priority}.`);
  }

  function removeQuestion(id: string) {
    const nextQuestions = questions.filter((question) => question.id !== id);
    setQuestions(nextQuestions);
    emitDraftChange(briefTitle, findings, nextQuestions);
    if (editingQuestionId === id) setEditingQuestionId(null);
    setHasEdits(true);
    setErrorMessage("");
    setFeedback("Question removed.");
  }

  function saveNewQuestion() {
    const text = newQuestion.text.trim();
    if (!text) {
      setErrorMessage("Enter question text before adding.");
      return;
    }
    const nextQuestions = sortQuestionsByPriority([
      ...questions,
      {
        id: createItemId("question"),
        text,
        priority: newQuestion.priority,
        added: true,
      },
    ]);
    setQuestions(nextQuestions);
    emitDraftChange(briefTitle, findings, nextQuestions);
    setNewQuestion({ text: "", priority: 2 });
    setAddingQuestion(false);
    setHasEdits(true);
    setErrorMessage("");
    setFeedback("Question added.");
  }

  function resetEdits() {
    const fresh = createEditableBrief(result);
    const freshTitle = deriveBriefTitle(sourceText, initialTitle);
    setFindings(fresh.findings);
    setQuestions(fresh.questions);
    setBriefTitle(freshTitle);
    emitDraftChange(freshTitle, fresh.findings, fresh.questions);
    setEditingFindingId(null);
    setAddingFinding(false);
    setEditingQuestionId(null);
    setAddingQuestion(false);
    setHasEdits(false);
    setErrorMessage("");
    setFeedback("Reverted to the original analysis.");
  }

  function buildPlainText(): string {
    return formatBriefAsPlainText({
      title: briefTitle,
      sourceText,
      disclosure,
      findings,
      questions,
    });
  }

  async function copyBrief() {
    clearFeedback();
    if (!navigator.clipboard?.writeText) {
      setErrorMessage("Clipboard access is unavailable. Use Export .txt instead.");
      return;
    }
    try {
      await navigator.clipboard.writeText(buildPlainText());
      setFeedback("Brief copied to clipboard.");
    } catch {
      setErrorMessage("Could not copy to clipboard. Use Export .txt instead.");
    }
  }

  function exportBrief() {
    clearFeedback();
    const content = buildPlainText();
    const filename = buildExportFilename(deriveBriefTitle(sourceText, briefTitle));
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setFeedback(`Exported ${filename}.`);
  }

  return (
    <div className={styles.sampleContent} aria-labelledby="review-title">
      <div className={styles.previewCallout}>
        <span className={styles.previewIcon} aria-hidden="true">
          i
        </span>
        {disclosure}
      </div>

      <div className={styles.briefToolbar}>
        <label className={styles.briefTitleField} htmlFor="brief-export-title">
          Brief title
          <input
            id="brief-export-title"
            name="briefTitle"
            className={styles.inlineInput}
            type="text"
            maxLength={120}
            value={briefTitle}
            onChange={(event) => {
              const nextTitle = event.target.value;
              setBriefTitle(nextTitle);
              emitDraftChange(nextTitle, findings, questions);
              setHasEdits(true);
            }}
            placeholder="Untitled brief"
          />
        </label>

        <div className={styles.briefMetaRow}>
          <span className={styles.briefCounts}>
            {confirmedCount} confirmed · {unclearCount} unclear · {missingFindings.length} missing
          </span>
          <div className={styles.exportActions}>
            {hasEdits && (
              <button
                className={styles.miniButton}
                type="button"
                onClick={resetEdits}
              >
                Reset edits
              </button>
            )}
            <button
              className={styles.miniButton}
              type="button"
              onClick={() => void copyBrief()}
            >
              Copy brief
            </button>
            <button
              className={styles.miniButton}
              type="button"
              onClick={exportBrief}
            >
              Export .txt
            </button>
          </div>
        </div>
      </div>

      {(feedback || errorMessage) && (
        <p
          className={errorMessage ? styles.inlineError : styles.inlineStatus}
          role={errorMessage ? "alert" : "status"}
        >
          {errorMessage || feedback}
        </p>
      )}

      <section className={styles.reviewSection} aria-labelledby="details-heading">
        <div className={styles.sectionTitle}>
          <h3 id="details-heading">Extracted details</h3>
          <div className={styles.sectionTitleActions}>
            <span>{findings.length} items</span>
            <button
              className={styles.inlineLinkButton}
              type="button"
              onClick={() => {
                clearFeedback();
                setEditingFindingId(null);
                setAddingFinding((open) => !open);
              }}
            >
              {addingFinding ? "Close" : "+ Add finding"}
            </button>
          </div>
        </div>

        {addingFinding && (
          <div
            className={styles.editCard}
            onKeyDown={(event) => {
              if (event.key === "Escape") setAddingFinding(false);
            }}
          >
            <div className={styles.editGrid}>
              <label className={styles.editField} htmlFor="new-finding-category">
                Category
                <input
                  id="new-finding-category"
                  name="newFindingCategory"
                  className={styles.inlineInput}
                  type="text"
                  maxLength={80}
                  value={newFinding.category}
                  onChange={(event) =>
                    setNewFinding((current) => ({ ...current, category: event.target.value }))
                  }
                  placeholder="e.g. Budget, Timeline, Scope"
                />
              </label>
              <label className={styles.editField} htmlFor="new-finding-status">
                Status
                <select
                  id="new-finding-status"
                  name="newFindingStatus"
                  className={styles.inlineSelect}
                  value={newFinding.status}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (!isFindingStatus(value)) return;
                    setNewFinding((current) => ({ ...current, status: value }));
                  }}
                >
                  <option value="confirmed">Confirmed</option>
                  <option value="unclear">Unclear</option>
                  <option value="missing">Missing</option>
                </select>
              </label>
            </div>
            <label className={styles.editField} htmlFor="new-finding-detail">
              Detail
              <textarea
                id="new-finding-detail"
                name="newFindingDetail"
                className={styles.inlineTextarea}
                maxLength={500}
                rows={2}
                value={newFinding.content}
                onChange={(event) =>
                  setNewFinding((current) => ({ ...current, content: event.target.value }))
                }
                placeholder="Describe the finding clearly…"
              />
            </label>
            {newFinding.status === "confirmed" && (
              <p className={styles.editHint}>
                Added Confirmed findings are exported without a source citation unless quoted in the request.
              </p>
            )}
            <div className={styles.editActions}>
              <button
                className={styles.miniButton}
                type="button"
                onClick={() => setAddingFinding(false)}
              >
                Cancel
              </button>
              <button
                className={styles.miniButtonStrong}
                type="button"
                onClick={saveNewFinding}
              >
                Add finding
              </button>
            </div>
          </div>
        )}

        {findings.length ? (
          findings.map((finding) => (
            <div className={styles.finding} key={finding.id}>
              {editingFindingId === finding.id ? (
                <div
                  className={styles.editCard}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setEditingFindingId(null);
                  }}
                >
                  <div className={styles.editGrid}>
                    <label className={styles.editField} htmlFor={`edit-finding-category-${finding.id}`}>
                      Category
                      <input
                        id={`edit-finding-category-${finding.id}`}
                        name={`editFindingCategory-${finding.id}`}
                        className={styles.inlineInput}
                        type="text"
                        maxLength={80}
                        value={findingDraft.category}
                        onChange={(event) =>
                          setFindingDraft((current) => ({
                            ...current,
                            category: event.target.value,
                          }))
                        }
                      />
                    </label>
                    <label className={styles.editField} htmlFor={`edit-finding-status-${finding.id}`}>
                      Status
                      <select
                        id={`edit-finding-status-${finding.id}`}
                        name={`editFindingStatus-${finding.id}`}
                        className={styles.inlineSelect}
                        value={findingDraft.status}
                        onChange={(event) => {
                          const value = event.target.value;
                          if (!isFindingStatus(value)) return;
                          setFindingDraft((current) => ({
                            ...current,
                            status: value,
                          }));
                        }}
                      >
                        <option value="confirmed">Confirmed</option>
                        <option value="unclear">Unclear</option>
                        <option value="missing">Missing</option>
                      </select>
                    </label>
                  </div>
                  <label className={styles.editField} htmlFor={`edit-finding-detail-${finding.id}`}>
                    Detail
                    <textarea
                      id={`edit-finding-detail-${finding.id}`}
                      name={`editFindingDetail-${finding.id}`}
                      className={styles.inlineTextarea}
                      maxLength={500}
                      rows={2}
                      value={findingDraft.content}
                      onChange={(event) =>
                        setFindingDraft((current) => ({
                          ...current,
                          content: event.target.value,
                        }))
                      }
                    />
                  </label>
                  {findingDraft.status === "missing" && finding.citations.length > 0 && (
                    <p className={styles.editHint}>
                      Missing items are exported as unresolved without source citations.
                    </p>
                  )}
                  <div className={styles.editActions}>
                    <button
                      className={styles.miniButton}
                      type="button"
                      onClick={() => setEditingFindingId(null)}
                    >
                      Cancel
                    </button>
                    <button
                      className={styles.miniButtonStrong}
                      type="button"
                      onClick={() => saveFindingEdit(finding.id)}
                    >
                      Save changes
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className={styles.findingTopline}>
                    {onStatusPill(finding.status, finding.status)}
                    <span className={styles.category}>{finding.category}</span>
                    {(finding.added || finding.edited) && (
                      <span className={styles.editedBadge}>
                        {finding.added ? "Added" : "Edited"}
                      </span>
                    )}
                    <div className={styles.itemActions}>
                      <button
                        className={styles.inlineLinkButton}
                        type="button"
                        aria-label={`Edit finding: ${finding.category}`}
                        onClick={() => startEditFinding(finding)}
                      >
                        Edit
                      </button>
                      <button
                        className={styles.inlineRemoveButton}
                        type="button"
                        aria-label={`Remove finding: ${finding.category}`}
                        onClick={() => removeFinding(finding)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <p className={styles.findingText}>{finding.content}</p>
                  {finding.status !== "missing" &&
                    finding.citations.map((citation) => (
                      <blockquote
                        className={styles.citation}
                        key={`${citation.start}-${citation.end}`}
                      >
                        “{citation.quote}”
                      </blockquote>
                    ))}
                </>
              )}
            </div>
          ))
        ) : (
          <p className={styles.findingText}>No findings remain. Add one or reset edits.</p>
        )}
      </section>

      <section className={styles.reviewSection} aria-labelledby="missing-heading">
        <div className={styles.sectionTitle}>
          <h3 id="missing-heading">Missing details</h3>
          <span>{missingFindings.length} fields</span>
        </div>
        {missingFindings.length ? (
          <div className={styles.missingList}>
            {missingFindings.map((finding) => (
              <div className={styles.missingItem} key={finding.id}>
                {onStatusPill("missing", "Missing")}
                <span>{finding.category}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className={styles.findingText}>No missing fields are listed.</p>
        )}
      </section>

      <section className={styles.reviewSection} aria-labelledby="questions-heading">
        <div className={styles.sectionTitle}>
          <h3 id="questions-heading">Ask the client</h3>
          <div className={styles.sectionTitleActions}>
            <span>Prioritized</span>
            <button
              className={styles.inlineLinkButton}
              type="button"
              onClick={() => {
                clearFeedback();
                setEditingQuestionId(null);
                setAddingQuestion((open) => !open);
              }}
            >
              {addingQuestion ? "Close" : "+ Add question"}
            </button>
          </div>
        </div>

        {addingQuestion && (
          <div
            className={styles.editCard}
            onKeyDown={(event) => {
              if (event.key === "Escape") setAddingQuestion(false);
            }}
          >
            <div className={styles.editGrid}>
              <label className={styles.editField} htmlFor="new-question-priority">
                Priority
                <select
                  id="new-question-priority"
                  name="newQuestionPriority"
                  className={styles.inlineSelect}
                  value={String(newQuestion.priority)}
                  onChange={(event) => {
                    if (!isPriority(event.target.value)) return;
                    setNewQuestion((current) => ({
                      ...current,
                      priority: Number(event.target.value) as AnalysisQuestion["priority"],
                    }));
                  }}
                >
                  <option value="1">P1 · High</option>
                  <option value="2">P2 · Medium</option>
                  <option value="3">P3 · Low</option>
                </select>
              </label>
            </div>
            <label className={styles.editField} htmlFor="new-question-text">
              Question
              <textarea
                id="new-question-text"
                name="newQuestionText"
                className={styles.inlineTextarea}
                maxLength={500}
                rows={2}
                value={newQuestion.text}
                onChange={(event) =>
                  setNewQuestion((current) => ({ ...current, text: event.target.value }))
                }
                placeholder="Ask a concrete question to resolve ambiguity…"
              />
            </label>
            <div className={styles.editActions}>
              <button
                className={styles.miniButton}
                type="button"
                onClick={() => setAddingQuestion(false)}
              >
                Cancel
              </button>
              <button
                className={styles.miniButtonStrong}
                type="button"
                onClick={saveNewQuestion}
              >
                Add question
              </button>
            </div>
          </div>
        )}

        {questions.length ? (
          <ol className={styles.questionList}>
            {questions.map((question) => (
              <li className={styles.questionRow} key={question.id}>
                {editingQuestionId === question.id ? (
                  <div
                    className={`${styles.editCard} ${styles.questionEditSpan}`}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setEditingQuestionId(null);
                    }}
                  >
                    <label className={styles.editField} htmlFor={`edit-question-priority-${question.id}`}>
                      Priority
                      <select
                        id={`edit-question-priority-${question.id}`}
                        name={`editQuestionPriority-${question.id}`}
                        className={styles.inlineSelect}
                        value={String(questionDraft.priority)}
                        onChange={(event) => {
                          if (!isPriority(event.target.value)) return;
                          setQuestionDraft((current) => ({
                            ...current,
                            priority: Number(event.target.value) as AnalysisQuestion["priority"],
                          }));
                        }}
                      >
                        <option value="1">P1 · High</option>
                        <option value="2">P2 · Medium</option>
                        <option value="3">P3 · Low</option>
                      </select>
                    </label>
                    <label className={styles.editField} htmlFor={`edit-question-text-${question.id}`}>
                      Question
                      <textarea
                        id={`edit-question-text-${question.id}`}
                        name={`editQuestionText-${question.id}`}
                        className={styles.inlineTextarea}
                        maxLength={500}
                        rows={2}
                        value={questionDraft.text}
                        onChange={(event) =>
                          setQuestionDraft((current) => ({
                            ...current,
                            text: event.target.value,
                          }))
                        }
                      />
                    </label>
                    <div className={styles.editActions}>
                      <button
                        className={styles.miniButton}
                        type="button"
                        onClick={() => setEditingQuestionId(null)}
                      >
                        Cancel
                      </button>
                      <button
                        className={styles.miniButtonStrong}
                        type="button"
                        onClick={() => saveQuestionEdit(question.id)}
                      >
                        Save question
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <select
                      id={`question-priority-${question.id}`}
                      name={`questionPriority-${question.id}`}
                      className={styles.prioritySelect}
                      aria-label={`Priority for question: ${question.text}`}
                      value={String(question.priority)}
                      onChange={(event) =>
                        changeQuestionPriority(question.id, event.target.value)
                      }
                    >
                      <option value="1">P1</option>
                      <option value="2">P2</option>
                      <option value="3">P3</option>
                    </select>
                    <div className={styles.questionBody}>
                      <span>{question.text}</span>
                      {(question.added || question.edited) && (
                        <span className={styles.editedBadge}>
                          {question.added ? "Added" : "Edited"}
                        </span>
                      )}
                    </div>
                    <div className={styles.itemActions}>
                      <button
                        className={styles.inlineLinkButton}
                        type="button"
                        aria-label={`Edit question: ${question.text}`}
                        onClick={() => startEditQuestion(question)}
                      >
                        Edit
                      </button>
                      <button
                        className={styles.inlineRemoveButton}
                        type="button"
                        aria-label={`Remove question: ${question.text}`}
                        onClick={() => removeQuestion(question.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p className={styles.findingText}>No follow-up questions remain.</p>
        )}
      </section>

      <p className={styles.reviewHint}>
        <span aria-hidden="true">↳</span>
        Verify every finding and citation against the original request before sharing.
      </p>
    </div>
  );
}
