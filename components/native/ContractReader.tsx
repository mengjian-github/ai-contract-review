"use client";

// The contract reader: one bounded work area. File or paste, optional
// comparison, one primary action, the result below. Everything runs on the
// device; nothing is sent anywhere.
import { useCallback, useMemo, useRef, useState } from "react";
import {
  CLAUSE_CATEGORIES,
  splitSentences,
  reviewText as reviewContract,
  compareText as compareVersions,
  type ClauseExcerpt,
  type DiffRow,
  type ReviewResult,
} from "@/lib/contract-engine";
import { extractContractFile } from "@/lib/contract-file";
import type { UiStrings } from "@/lib/ui-strings";

const SAMPLE_CONTRACT = [
  "CONSULTING AGREEMENT",
  "",
  "1. Services. The Consultant will provide product design services as described in Schedule A.",
  "2. Fees. Client shall pay a monthly fee of $2,400.00, invoiced on the first business day of each month.",
  "3. Payment. Invoices are due within 30 days of receipt. A late fee of 1.5% per month applies to overdue invoices.",
  "4. Term. This Agreement begins on 1 March 2027 and continues until 28 February 2028.",
  "5. Renewal. This Agreement automatically renews for successive one-year terms unless either party gives written notice of non-renewal at least 60 days before the renewal date.",
  "6. Termination. Either party may terminate this Agreement for any reason with 30 days' written notice. Client may terminate immediately for material breach.",
  "7. Confidentiality. Each party will keep the other's confidential information secret during and after the term.",
].join("\n");

const SAMPLE_REVISED = SAMPLE_CONTRACT
  .replace("$2,400.00", "$2,750.00")
  .replace("due within 30 days", "due within 14 days")
  .replace("begins on 1 March 2027", "begins on 15 March 2027")
  .replace("with 30 days' written notice", "with 45 days' written notice")
  .replace(
    "renews for successive one-year terms unless either party gives written notice of non-renewal at least 60 days",
    "renews for successive one-year terms unless either party gives written notice of non-renewal at least 90 days",
  );

type Phase = "idle" | "reading" | "reviewing" | "done" | "error";

interface ReaderState {
  fileA: File | null;
  fileB: File | null;
  pasteA: string;
  pasteB: string;
  mode: "file" | "paste";
  compare: boolean;
}

const EMPTY: ReaderState = {
  fileA: null,
  fileB: null,
  pasteA: "",
  pasteB: "",
  mode: "file",
  compare: false,
};

function formatCount(result: ReviewResult): string {
  return `${result.wordCount.toLocaleString()} words`;
}

export default function ContractReader({ strings }: { strings: UiStrings }) {
  const [state, setState] = useState<ReaderState>(EMPTY);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("");
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [diffs, setDiffs] = useState<DiffRow[] | null>(null);
  const [sourceText, setSourceText] = useState("");
  const [revisedText, setRevisedText] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [selected, setSelected] = useState<ClauseExcerpt | null>(null);
  const [sourceTab, setSourceTab] = useState<"original" | "revised">("original");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resultRef = useRef<HTMLDivElement | null>(null);

  const patch = useCallback((next: Partial<ReaderState>) => {
    setState((prev) => ({ ...prev, ...next }));
  }, []);

  const flash = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 5000);
  }, []);

  const MIN_CHARS = 40;
  const compare = Boolean(state.fileB || state.pasteB.trim().length >= MIN_CHARS);
  const hasInput = Boolean(state.fileA) || state.pasteA.trim().length >= MIN_CHARS;

  const working = phase === "reading" || phase === "reviewing";

  const reset = useCallback(() => {
    setState(EMPTY);
    setPhase("idle");
    setProgress(0);
    setStage("");
    setResult(null);
    setDiffs(null);
    setSourceText("");
    setRevisedText("");
    setError("");
    setSelected(null);
    setSourceTab("original");
    flash(strings.clearDone);
  }, [flash, strings.clearDone]);

  const loadSample = useCallback(() => {
    patch({ mode: "paste", compare: false, pasteA: SAMPLE_CONTRACT, pasteB: "" });
    setResult(null);
    setDiffs(null);
    setPhase("idle");
    setError("");
    setSelected(null);
  }, [patch]);

  const run = useCallback(async () => {
    if (working) return;
    setError("");
    setResult(null);
    setDiffs(null);
    setSelected(null);
    setPhase("reading");
    setProgress(8);
    setStage(strings.parsing);
    try {
      let textA = "";
      let textB = "";
      if (state.fileA) {
        textA = await extractContractFile(state.fileA);
        setSourceText(textA);
        setProgress(40);
        if (compare && state.fileB) {
          setStage(strings.parsing);
          textB = await extractContractFile(state.fileB);
          setRevisedText(textB);
        }
      } else {
        textA = state.pasteA;
        textB = compare ? state.pasteB : "";
        setSourceText(textA);
        setRevisedText(textB);
      }
      setProgress(compare ? 62 : 68);
      setPhase("reviewing");
      setStage(compare ? strings.comparing : strings.finding);
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (!textA || textA.trim().length < 80) throw new Error(strings.tooShort);
      const review = reviewContract(textA, state.fileA ? state.fileA.name : "Pasted contract");
      setResult(review);
      if (compare) {
        if (!textB || textB.trim().length < 80) throw new Error(strings.compareRequired);
        setDiffs(compareVersions(textA, textB));
      }
      setProgress(100);
      setPhase("done");
      setStage("");
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    } catch (err) {
      setPhase("error");
      setProgress(0);
      setStage("");
      setError(err instanceof Error ? err.message : strings.readError);
    }
  }, [state, strings, working]);

  const download = useCallback(() => {
    if (!result) return;
    const lines: string[] = [
      `# ${strings.reportTitle}`,
      "",
      `- ${strings.reportSource}: ${result.sourceName} (${formatCount(result)})`,
      `- ${strings.reportPrivacy}`,
      "",
    ];
    for (const category of CLAUSE_CATEGORIES) {
      const items = result.excerpts.filter((excerpt) => excerpt.category === category.id);
      lines.push(`## ${category.title}`);
      if (!items.length) {
        lines.push(`- ${strings.noClauses}`);
      } else {
        for (const item of items) lines.push(`- ${item.text}`);
      }
      lines.push("");
    }
    if (diffs) {
      lines.push(`## ${strings.reportComparison}`, "");
      for (const row of diffs) {
        if (row.kind === "unchanged") continue;
        const label = row.kind === "added" ? strings.added : row.kind === "removed" ? strings.removed : strings.changed;
        lines.push(`### ${label}`, row.kind === "removed" ? row.before ?? "" : row.after ?? "", "");
      }
    }
    const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "contract-review-report.md";
    link.click();
    URL.revokeObjectURL(url);
    flash(strings.downloaded);
  }, [diffs, flash, result, strings]);

  const toggleCompare = useCallback(() => {
    patch({ compare: !state.compare });
  }, [patch, state.compare]);

  const pickFiles = useCallback(
    (files: FileList | null) => {
      if (!files?.length) return;
      if (files.length >= 2) {
        patch({ fileA: files[0], fileB: files[1], compare: true });
      } else {
        patch({ fileA: files[0] });
      }
    },
    [patch],
  );

  const grouped = useMemo(() => {
    if (!result) return [] as { id: string; title: string; description: string; items: ClauseExcerpt[] }[];
    return CLAUSE_CATEGORIES.map((category) => ({
      id: category.id,
      title: category.title,
      description: category.description,
      items: result.excerpts.filter((excerpt) => excerpt.category === category.id),
    }));
  }, [result]);

  const excerptCount = result ? result.excerpts.length : 0;
  const changeCount = diffs ? diffs.filter((row) => row.kind !== "unchanged").length : 0;
  const sourceLines = (sourceTab === "original" ? sourceText : revisedText).split("\n");

  return (
    <div
      className="contract-reader"
      data-capability="local-contract-reader"
      data-operation="tool-spec"
      data-state={phase === "done" ? "success" : phase === "error" ? "error" : working ? "working" : "idle"}
    >
      <p className="reader-privacy" data-tool-status role="status">
        {toast || (working ? stage || strings.working : error ? error : strings.localNote)}
      </p>

      <div className="reader-inputs">
        <div className="reader-modes" role="tablist" aria-label={strings.modeFile}>
          <button
            type="button"
            role="tab"
            aria-selected={state.mode === "file"}
            className={state.mode === "file" ? "mode-tab is-active" : "mode-tab"}
            onClick={() => patch({ mode: "file" })}
          >
            {strings.modeFile}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={state.mode === "paste"}
            className={state.mode === "paste" ? "mode-tab is-active" : "mode-tab"}
            onClick={() => patch({ mode: "paste" })}
          >
            {strings.modePaste}
          </button>
        </div>

        <div className="reader-files" hidden={state.mode !== "file"}>
            <label className="reader-drop ss-drop" data-primary-upload>
              <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" />
                <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
              </svg>
              <span className="reader-drop-text">{state.fileA ? `${strings.selectedFile}: ${state.fileA.name}` : strings.dropFile}</span>
              <span className="ss-primary ss-secondary reader-choose">{state.fileA ? strings.changeFile : strings.chooseFile}</span>
              <input
                type="file"
                className="reader-file-input"
                accept=".pdf,.docx,.txt,.md,application/pdf"
                multiple
                data-tool-input="source-files"
                placeholder="source_files"
                onChange={(event) => {
                  pickFiles(event.target.files);
                }}
              />
            </label>
            <label className="reader-drop ss-drop" data-tool-input="revised-files">
              <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M8 4h8l4 4v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
                <path d="M8 12h8M8 16h5" />
              </svg>
              <span className="reader-drop-text">
                {state.fileB ? `${strings.selectedSecondFile}: ${state.fileB.name}` : strings.dropTwoFiles}
              </span>
              <span className="ss-secondary reader-choose">{state.fileB ? strings.changeFile : strings.chooseSecondFile}</span>
              <input
                type="file"
                className="reader-file-input"
                accept=".pdf,.docx,.txt,.md,application/pdf"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  patch({ fileB: file });
                  event.target.value = "";
                }}
              />
            </label>
          </div>

          <div className="reader-pastes" hidden={state.mode !== "paste"}>
            <label className="reader-paste">
              <span className="ss-field-label">{strings.pasteLabel}</span>
              <textarea
                data-tool-input="contract-text"
                data-primary-paste
                rows={6}
                value={state.pasteA}
                placeholder={strings.pastePlaceholder}
                onChange={(event) => patch({ pasteA: event.target.value })}
              />
            </label>
            <label className="reader-paste" hidden={!state.compare}>
              <span className="ss-field-label">{strings.secondPasteLabel}</span>
              <textarea
                data-tool-input="comparison-text"
                rows={6}
                value={state.pasteB}
                placeholder={strings.secondPastePlaceholder}
                onChange={(event) => patch({ pasteB: event.target.value })}
              />
            </label>
          </div>

        <div className="reader-actions">
          <button
            type="button"
            className="ss-primary primary reader-run"
            data-jtbd-action="review"
            onClick={run}
            aria-disabled={working ? true : undefined}
            aria-busy={working}
          >
            {working ? strings.working : hasInput ? (compare ? strings.runCompare : strings.runReview) : strings.addContract}
          </button>
          <button type="button" className="reader-toggle" onClick={toggleCompare} aria-pressed={state.compare}>
            <span className="reader-check" aria-hidden="true">{state.compare ? "✓" : ""}</span>
            {strings.compareToggle}
          </button>
          <button type="button" className="reader-toggle" onClick={loadSample}>{strings.sample}</button>
        </div>
        {state.compare ? <p className="reader-hint">{strings.compareHint}</p> : null}

        {working ? (
          <div className="reader-progress">
            <progress role="progressbar" aria-label={strings.progressLabel} value={progress} max={100} />
            <span>{stage}</span>
          </div>
        ) : null}
      </div>

      {phase === "error" && error ? (
        <p className="reader-error" data-error role="alert">{strings.errorTitle}: {error}</p>
      ) : null}

      {result ? (
        <div ref={resultRef} className="reader-result" data-tool-output>
          <div className="reader-result-head">
            <p className="reader-result-count">
              {compare && diffs ? changeCount : excerptCount}{" "}
              {compare && diffs ? strings.resultCompareSummary : strings.resultSummary}
              <span className="reader-result-meta">
                {result.sourceName} · {formatCount(result)}
              </span>
            </p>
            <div className="reader-result-actions">
              <button type="button" className="ss-secondary" onClick={download}>{strings.download}</button>
              <button type="button" className="ss-secondary" onClick={reset}>{strings.clear}</button>
            </div>
          </div>

          {selected ? (
            <div className="reader-source">
              <div className="reader-source-head">
                <p>{strings.sourceTitle}</p>
                {revisedText ? (
                  <div className="reader-source-tabs">
                    <button type="button" aria-pressed={sourceTab === "original"} onClick={() => setSourceTab("original")}>
                      {strings.sourceOriginal}
                    </button>
                    <button type="button" aria-pressed={sourceTab === "revised"} onClick={() => setSourceTab("revised")}>
                      {strings.sourceRevised}
                    </button>
                  </div>
                ) : null}
                <button type="button" className="reader-source-close" onClick={() => setSelected(null)}>{strings.closeSource}</button>
              </div>
              <pre className="reader-source-text">
                {sourceLines.map((line, index) => {
                  const hit = sourceTab === "original" && selected && line.includes(selected.text);
                  return hit ? (
                    <mark key={index}>{line}</mark>
                  ) : (
                    <span key={index}>{line + "\n"}</span>
                  );
                })}
              </pre>
            </div>
          ) : null}

          <div className="reader-clauses">
            {grouped.map((group) => (
              <section key={group.id} className="reader-group" data-clause-group={group.id}>
                <h3>
                  {group.title}
                  <span className="reader-group-count">{group.items.length}</span>
                </h3>
                <p className="reader-group-desc">{group.description}</p>
                {group.items.length ? (
                  <ul>
                    {group.items.map((item) => (
                      <li key={item.id} data-clause-tab>
                        <span className="reader-excerpt" data-source-excerpt>{item.text}</span>
                        <button
                          type="button"
                          className="reader-go-source"
                          onClick={() => {
                            setSelected(item);
                            setSourceTab("original");
                          }}
                        >
                          {strings.showExcerpt}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="reader-empty">{strings.noClauses}</p>
                )}
              </section>
            ))}
          </div>

          {diffs ? (
            <div className="reader-diff" data-diff-table>
              <h3>{strings.reportComparison}</h3>
              <table>
                <thead>
                  <tr>
                    <th scope="col">{strings.originalColumn}</th>
                    <th scope="col">{strings.revisedColumn}</th>
                  </tr>
                </thead>
                <tbody>
                  {diffs.map((row) => {
                    if (row.kind === "unchanged") return null;
                    return (
                      <tr key={row.id} data-diff={row.kind}>
                        <td>
                          {row.before ?? ""}
                          {row.kind === "changed" ? <span className="reader-diff__kind">{strings.changed}</span> : null}
                        </td>
                        <td>{row.after ?? ""}</td>
                      </tr>
                    );
                  })}
                  {changeCount === 0 ? (
                    <tr>
                      <td colSpan={2}>{strings.noChanges}</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          ) : null}

          <p className="reader-legal">{strings.notLegalAdvice}</p>
        </div>
      ) : null}

      {toast ? (
        <p className="reader-toast" role="status" aria-live="polite">{toast}</p>
      ) : null}
    </div>
  );
}
