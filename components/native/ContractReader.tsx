"use client";

// The contract reader: one bounded work area. File or paste, optional
// comparison, one primary action, the result below. Everything runs on the
// device; nothing is sent anywhere.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CLAUSE_CATEGORIES,
  reviewText as reviewContract,
  compareText as compareVersions,
  type ClauseExcerpt,
  type DiffRow,
  type ReviewResult,
} from "@/lib/contract-engine";
import { ACCEPTED_FILE_FORMATS, MAX_FILE_SIZE_MB, MAX_FILE_BYTES, extractContractFile } from "@/lib/contract-file";
import type { UiStrings } from "@/lib/ui-strings";
import { uiStringsFor } from "@/lib/ui-strings";

// Preserve the source text. Compare complete words and amounts, ignoring
// whitespace while matching. Bound the work for long pasted clauses.
function changedWords(before = "", after = "") {
  const parts = (line: string) => line.match(/\s+|[^\s]+/gu) ?? [];
  const left = parts(before), right = parts(after);
  const a = left.filter(t => t.trim()), b = right.filter(t => t.trim());
  const sameA = new Set<number>(), sameB = new Set<number>();
  if (a.length && b.length && (a.length + 1) * (b.length + 1) <= 64000) {
    const step = b.length + 1;
    const lengths = new Uint16Array((a.length + 1) * step);
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        const k = i * step + j;
        lengths[k] = a[i] === b[j] ? lengths[k + step + 1] + 1 : Math.max(lengths[k + step], lengths[k + 1]);
      }
    }
    for (let i = 0, j = 0; i < a.length && j < b.length;) {
      const k = i * step + j;
      if (a[i] === b[j]) { sameA.add(i++); sameB.add(j++); }
      else if (lengths[k + step] > lengths[k + 1]) i++;
      else j++;
    }
  }
  function inline(tokens: string[], kept: Set<number>) {
    if (!kept.size && tokens.length > 40) return tokens.join("");
    let word = 0;
    return tokens.map((part, i) => !part.trim() || kept.has(word++) ? part : <mark key={i}>{part}</mark>);
  }
  return [inline(left, sameA), inline(right, sameB)] as const;
}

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

  const fileRef = useRef<HTMLInputElement>(null);
  const revisionRef = useRef<HTMLInputElement>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLButtonElement>(null);
  const patch = useCallback((next: Partial<ReaderState>) => {
    setState((prev) => ({ ...prev, ...next }));
    setResult(null); setDiffs(null); setSelected(null); setError(""); setPhase("idle"); setToast("");
  }, []);

  const flash = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 5000);
  }, []);

  const compare = state.compare;
  const needsRevision = compare && state.mode === "file" && Boolean(state.fileA) && !state.fileB;
  const hasInput = state.mode === "file" ? Boolean(state.fileA) : Boolean(state.pasteA.trim());

  const pickFirst = state.mode === "file" && !state.fileA;
  const pickSecond = needsRevision;
  const awaitingFile = pickFirst || pickSecond;
  const missingPaste = state.mode === "paste" && (!hasInput || (compare && !state.pasteB.trim()));
  const working = phase === "reading" || phase === "reviewing";

  const reset = useCallback(() => {
    if (fileRef.current) fileRef.current.value = "";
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
    if (fileRef.current) fileRef.current.value = "";
    patch({ mode: "paste", compare: true, pasteA: SAMPLE_CONTRACT, pasteB: SAMPLE_REVISED, fileA: null, fileB: null });
    setResult(null);
    setDiffs(null);
    setPhase("idle");
    setError("");
    setSelected(null);
  }, [patch]);

  const run = useCallback(async () => {
    if (working) return;
    if (!hasInput) {
      if (state.mode === "file") fileRef.current?.click();
      else pasteRef.current?.focus();
      return;
    }
    if (needsRevision) { revisionRef.current?.click(); return; }
    setToast(""); setRevisedText(""); setSourceTab("original");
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
      if (state.mode === "file" && state.fileA) {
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
      if (compare && textB.trim().length < 80) throw new Error(strings.compareRequired);
      const review = reviewContract(textA, state.mode === "file" && state.fileA ? state.fileA.name : "Pasted contract");
      setResult(review);
      if (compare) {
        setDiffs(compareVersions(textA, textB));
      }
      setProgress(100);
      setPhase("done");
      setStage("");

    } catch (err) {
      setPhase("error");
      setProgress(0);
      setStage("");
      setError(err instanceof Error ? err.message : strings.readError);
    }
  }, [state, strings, working, compare, hasInput, needsRevision]);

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
    // The link must be in the document: a detached anchor's click never
    // reaches the site-events listener, so the export went unrecorded.
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash(strings.downloaded);
  }, [diffs, flash, result, strings]);

  const toggleCompare = useCallback(() => {
    patch({ compare: !state.compare });
  }, [patch, state.compare]);

  const pickFiles = useCallback(
    (files: FileList | null) => {
      if (!files?.length) return;
      for (const file of Array.from(files)) {
        if (file.size > MAX_FILE_BYTES) {
          patch({ mode: "file", ...(state.compare ? { fileA: files[0] } : { fileA: files[0], fileB: null }) });
          setPhase("error");
          setError(uiStringsFor().tooLarge);
          return;
        }
      }
      if (files.length >= 2) {
        patch({ mode: "file", fileA: files[0], fileB: files[1], compare: true });
      } else {
        patch({ mode: "file", fileA: files[0], ...(state.compare ? {} : { fileB: null }) });
      }
    },
    [patch, state.compare],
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

  useEffect(() => {
    if (result) resultRef.current?.scrollIntoView({ behavior: "instant", block: "start" });
  }, [result]);

  const excerptCount = result ? result.excerpts.length : 0;
  const changeCount = diffs ? diffs.filter((row) => row.kind !== "unchanged").length : 0;
  const focusSource = () => requestAnimationFrame(() => {
    const panel = panelRef.current;
    if (!panel) return;
    panel.focus({preventScroll: true});
    panel.scrollIntoView({block: "start", behavior: "instant"});
    const pre = panel.querySelector("pre");
    const hit = pre?.querySelector("mark");
    if (!pre) return;
    if (!hit) { pre.scrollTop = 0; return; }
    const box = hit.getBoundingClientRect();
    const top = box.top - pre.getBoundingClientRect().top - pre.clientTop + pre.scrollTop;
    const room = Math.max(0, pre.clientHeight - box.height);
    pre.scrollTop = Math.max(0, Math.floor(top - room / 2));
  });

  return (
    <div
      className="contract-reader"
      data-capability="local-contract-reader"
      data-operation="tool-spec"
      data-state={phase === "done" ? "success" : phase === "error" ? "error" : working ? "working" : "idle"}
    >
      <p className="reader-privacy" data-tool-status role="status">
        {toast || (working ? stage || strings.working : strings.localNote)}
      </p>

      <div className="reader-inputs" inert={working}>
        <div className="reader-modes" role="tablist" aria-label={strings.modeFile}>
          <button
            type="button"
            role="tab"
            aria-selected={state.mode === "file"}
            className={state.mode === "file" ? "mode-tab is-active" : "mode-tab"}
            onClick={() => state.mode !== "file" && patch({ mode: "file" })}
          >
            File
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={state.mode === "paste"}
            className={state.mode === "paste" ? "mode-tab is-active" : "mode-tab"}
            onClick={() => state.mode !== "paste" && patch({ mode: "paste" })}
          >
            {strings.modePaste}
          </button>
        </div>

        <div className="reader-files" hidden={state.mode !== "file"}>
            <div className="reader-drop ss-drop" data-primary-upload onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (!working) pickFiles(event.dataTransfer.files); }}>
              <label htmlFor="source_files" className="reader-file-label" title="Choose local contract files (source_files)">
              <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" />
                <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
              </svg>
              <span className="reader-drop-text">{state.fileA ? `${strings.selectedFile}: ${state.fileA.name}` : compare ? "Original contract" : strings.dropFile}</span>
              {state.fileA && <span className="ss-secondary reader-choose">{strings.changeFile}</span>}
              <input
                ref={fileRef}
                tabIndex={pickFirst ? -1 : 0}
                aria-label={state.fileA ? strings.changeFile : strings.chooseFile}
                type="file"
                className="reader-file-input"
                accept=".pdf,.docx,.txt,.md,application/pdf"
                multiple
                data-tool-input="source-files"
                id="source_files"
                name="source_files"
                onChange={(event) => {
                  pickFiles(event.target.files);
                }}
              />
              </label>
              {pickFirst && <button type="button" data-jtbd-action="review" className="ss-primary primary reader-open-file" onClick={run}>{compare ? "Choose original" : strings.chooseFile}</button>}
            </div>
            {compare && <div className="reader-drop ss-drop" onDragOver={event => event.preventDefault()} onDrop={event => {
              event.preventDefault();
              const file = event.dataTransfer.files[0];
              if (file && !working) patch({ fileB: file });
            }}>
              <label htmlFor="revision_file" className="reader-file-label">
              <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5" />
                <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
              </svg>
              <span className="reader-drop-text">{state.fileB ? strings.selectedSecondFile + ": " + state.fileB.name : "Revised contract"}</span>
              {!pickSecond && <span className="ss-secondary reader-choose">{state.fileB ? strings.changeFile : "Choose revision"}</span>}
              <input id="revision_file" name="revision_file" ref={revisionRef} aria-label={strings.chooseSecondFile} tabIndex={pickSecond ? -1 : 0} type="file" className="reader-file-input" accept=".pdf,.docx,.txt,.md,application/pdf" onChange={event => {
                const file = event.target.files?.[0];
                if (file) patch({ fileB: file });
              }} />
              </label>
              {pickSecond && <button type="button" data-jtbd-action="review" className="ss-primary primary reader-open-file" onClick={run}>Choose revision</button>}
            </div>}
          </div>

          <div className="reader-pastes" hidden={state.mode !== "paste"}>
            <label className="reader-paste">
              <span className="ss-field-label">{strings.pasteLabel}</span>
              <textarea
                data-tool-input="contract-text"
                ref={pasteRef}
                data-primary-paste
                rows={6}
                value={state.pasteA}
                placeholder={strings.pastePlaceholder}
                onChange={(event) => patch({ pasteA: event.target.value, ...(event.target.value ? { mode: "paste" as const } : {}) })}
              />
            </label>
            <label className="reader-paste" hidden={!state.compare}>
              <span className="ss-field-label">{strings.secondPasteLabel}</span>
              <textarea
                data-tool-input="comparison-text"
                rows={6}
                value={state.pasteB}
                placeholder={strings.secondPastePlaceholder}
                onChange={(event) => patch({ pasteB: event.target.value, ...(event.target.value ? { mode: "paste" as const, compare: true } : {}) })}
              />
            </label>
          </div>

        <div className="reader-actions">
          {!awaitingFile && <button
            type="button"
            className="ss-primary primary reader-run"
            data-jtbd-action="review"
            onClick={run}
            disabled={missingPaste || working}
            aria-busy={working}
          >
            {working ? strings.working : compare ? strings.runCompare : strings.runReview}
          </button>}
          <details className="reader-advanced">
            <summary>{strings.moreOptions}</summary>
            <div className="reader-advanced-actions">
              <button type="button" className="reader-toggle" onClick={toggleCompare} aria-pressed={state.compare}>
                <span className="reader-check" aria-hidden="true">{state.compare ? "✓" : ""}</span>
                {strings.compareToggle}
              </button>
              <button type="button" className="reader-toggle" onClick={loadSample} data-shipsite-sample>{strings.sample}</button>
            </div>
          </details>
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
        <div className="reader-error" data-error role="alert">
          <p>{strings.errorTitle}: {error}</p>
          {/* The failure is never a dead end: the tabs, pastes and actions stay
              available above, and the same failure has one obvious next step. */}
          <p className="reader-error-fallback">
            <button
              type="button"
              className="ss-secondary"
              onClick={() => {
                patch({ mode: "paste", pasteA: "" });
                setPhase("idle");
                setError("");
                requestAnimationFrame(() => pasteRef.current?.focus());
              }}
            >
              {strings.modePaste}
            </button>{" "}
            {strings.pasteModeHint}
          </p>
        </div>
      ) : null}

      {result ? (
        <div ref={resultRef} className="reader-result" data-tool-output>
          <div className="reader-result-head">
            <p className="reader-result-count">
              {compare && diffs ? changeCount : excerptCount}{" "}
              {compare && diffs ? strings.resultCompareSummary : excerptCount === 1 ? "exact source excerpt found" : strings.resultSummary}
              <span className="reader-result-meta">
                {result.sourceName} · {formatCount(result)}
              </span>
            </p>
            <div className="reader-result-actions">
              <button type="button" className="ss-secondary" data-shipsite-export="md" onClick={download}>{strings.download}</button>
              <button type="button" className="ss-secondary" onClick={reset}>{strings.clear}</button>
            </div>
          </div>

          {toast && <p className="reader-toast" aria-hidden="true">{toast}</p>}
          {selected ? (
            <div className="reader-source" id="reader-source-panel" ref={panelRef} role="region" tabIndex={-1} aria-label={strings.sourceTitle}>
              <div className="reader-source-head">
                <p>{strings.sourceTitle}</p>
                {revisedText ? (
                  <div className="reader-source-tabs">
                    <button type="button" aria-pressed={sourceTab === "original"} onClick={() => { setSourceTab("original"); focusSource(); }}>
                      {strings.sourceOriginal}
                    </button>
                    <button type="button" aria-pressed={sourceTab === "revised"} onClick={() => { setSourceTab("revised"); focusSource(); }}>
                      {strings.sourceRevised}
                    </button>
                  </div>
                ) : null}
                <button type="button" className="reader-source-close" onClick={() => { setSelected(null); requestAnimationFrame(() => returnTo.current?.focus()); }}>{strings.closeSource}</button>
              </div>
              <pre className="reader-source-text">
                {sourceTab === "original" ? <>{sourceText.slice(0, selected.start)}<mark>{sourceText.slice(selected.start, selected.end)}</mark>{sourceText.slice(selected.end)}</> : revisedText}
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
                        <button type="button" className="reader-open-source"
                          aria-expanded={selected?.id === item.id}
                          aria-controls={selected?.id === item.id ? "reader-source-panel" : undefined}
                          onClick={event => {
                            returnTo.current = event.currentTarget;
                            setSelected(item);
                            setSourceTab("original");
                            focusSource();
                          }}
                        >
                          <span className="reader-excerpt" data-source-excerpt>{item.text}</span>
                          <span className="reader-go-source">{strings.showExcerpt}</span>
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
              <h3>Changed clauses</h3>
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
                    const [original, revision] = changedWords(row.before, row.after);
                    return (
                      <tr key={row.id} data-diff={row.kind}>
                        <td data-column={strings.originalColumn}>
                          {row.before ? original : <span className="reader-absent">Added in revision</span>}
                        </td>
                        <td data-column={strings.revisedColumn}>{row.after ? revision : <span className="reader-absent">Removed in revision</span>}</td>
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


    </div>
  );
}
