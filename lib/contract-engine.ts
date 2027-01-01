export const CLAUSE_CATEGORIES = [
  { id: "amount", title: "Amounts", description: "Currency amounts and stated sums" },
  { id: "payment", title: "Payment terms", description: "Due dates, invoices, fees and billing" },
  { id: "date", title: "Dates", description: "Written and numeric dates" },
  { id: "renewal", title: "Auto-renewal", description: "Renewal, extension and successive terms" },
  { id: "termination", title: "Termination", description: "Ending, cancelling and notice language" },
] as const;

export type ClauseCategory = (typeof CLAUSE_CATEGORIES)[number]["id"];

export interface SourceSentence {
  text: string;
  start: number;
  end: number;
}

export interface ClauseExcerpt extends SourceSentence {
  id: string;
  category: ClauseCategory;
}

export interface ReviewResult {
  sourceName: string;
  wordCount: number;
  characterCount: number;
  excerpts: ClauseExcerpt[];
}

export type DiffKind = "unchanged" | "added" | "removed" | "changed";
export interface DiffRow {
  id: string;
  kind: DiffKind;
  before?: string;
  after?: string;
}

export const amountPattern =/(?:[$£€¥₹]\s?\d[\d,]*(?:\.\d{1,2})?|\b\d[\d,]*(?:\.\d{1,2})?\s?(?:USD|dollars?|EUR|euros?|GBP|pounds?)\b)/i;
const paymentPattern = /\b(?:payment|payments|payable|invoice|invoices|invoiced|billing|billed|fee|fees|deposit|due|net\s*\d+|late\s+(?:fee|payment)|remuneration|compensation|retainer)\b/i;
const month = "(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)";
export const datePattern =new RegExp(`(?:\\b${month}\\.?(?:\\s+\\d{1,2}(?:st|nd|rd|th)?,?)?\\s+\\d{4}\\b|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${month}\\.?\\s+\\d{4}\\b|\\b\\d{4}-\\d{1,2}-\\d{1,2}\\b|\\b\\d{1,2}[\\/]\\d{1,2}[\\/]\\d{2,4}\\b)`, "i");
const renewalPattern = /\b(?:auto(?:matic(?:ally)?)?[ -]?renew\w*|automatic\s+renewal|renewal|renews?|evergreen|successive\s+(?:terms?|periods?)|extend(?:s|ed|ing)?\s+(?:automatically|for\s+(?:an?|successive|additional)))\b/i;
const renewalUnlessPattern = /\bunless\b[\s\S]{0,180}\b(?:terminat\w+|cancel\w*|non-?renew\w*)\b/i;
const terminationPattern = /\b(?:terminat\w+|cancel(?:lation|lations|led|ling|ing)?|notice\s+period|end(?:s|ing)?\s+(?:this\s+)?(?:agreement|contract)|expir(?:es|ed|ation|y))\b/i;

function isClauseMatch(category: ClauseCategory, sentence: string): boolean {
  switch (category) {
    case "amount": return amountPattern.test(sentence);
    case "payment": return paymentPattern.test(sentence);
    case "date": return datePattern.test(sentence);
    case "renewal": return renewalPattern.test(sentence) || renewalUnlessPattern.test(sentence);
    case "termination": return terminationPattern.test(sentence);
  }
}

/** Split at sentence punctuation only when the next token can start a sentence.
 * Dots inside decimals, abbreviations such as No. 5, and source whitespace stay intact.
 */
export function splitSentences(text: string): SourceSentence[] {
  const ranges: SourceSentence[] = [];
  let start = 0;
  const push = (end: number) => {
    const raw = text.slice(start, end);
    const leading = raw.length - raw.trimStart().length;
    const trailing = raw.length - raw.trimEnd().length;
    const cleanStart = start + leading;
    const cleanEnd = end - trailing;
    if (cleanEnd > cleanStart) ranges.push({ text: text.slice(cleanStart, cleanEnd), start: cleanStart, end: cleanEnd });
    start = end;
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === "\n" && text[i + 1] === "\n") {
      push(i + 2);
      i += 1;
      continue;
    }
    if (!".!?".includes(char)) continue;
    if (char === "." && /\d/.test(text[i - 1] || "") && /\d/.test(text[i + 1] || "")) continue;
    const before = text.slice(Math.max(0, i - 8), i + 1);
    if (/\b(?:No|Mr|Mrs|Ms|Dr|Inc|Ltd|LLC|e\.g|i\.e)\.$/i.test(before)) continue;
    let next = i + 1;
    while (text[next] !== undefined && "\"')]}".includes(text[next])) next += 1;
    if (!/\s/.test(text[next] || "") && next < text.length) continue;
    while (text[next] !== undefined && /\s/.test(text[next])) next += 1;
    if (next >= text.length || /[A-Z0-9“‘"‘(\[]/.test(text[next])) {
      push(Math.min(next, text.length));
      i = Math.max(i, next - 1);
    }
  }
  push(text.length);
  return ranges;
}

export function reviewText(text: string, sourceName = "Pasted contract"): ReviewResult {
  const excerpts: ClauseExcerpt[] = [];
  for (const sentence of splitSentences(text)) {
    for (const category of CLAUSE_CATEGORIES) {
      if (!isClauseMatch(category.id, sentence.text)) continue;
      excerpts.push({ ...sentence, category: category.id, id: `${category.id}-${excerpts.length + 1}` });
    }
  }
  const words = text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu);
  return { sourceName, wordCount: words?.length || 0, characterCount: text.length, excerpts };
}

/** Longest-common-subsequence diff. Adjacent removals/additions become one changed row. */
export function compareText(before: string, after: string): DiffRow[] {
  const a = splitSentences(before).map((part) => part.text);
  const b = splitSentences(after).map((part) => part.text);
  if (a.length * b.length > 2_500_000) throw new Error("These versions are too long to compare together. Compare one section at a time.");
  const matrix: number[][] = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      matrix[i][j] = a[i] === b[j] ? matrix[i + 1][j + 1] + 1 : Math.max(matrix[i + 1][j], matrix[i][j + 1]);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  const add = (kind: DiffKind, beforeText?: string, afterText?: string) => rows.push({ id: `diff-${rows.length + 1}`, kind, before: beforeText, after: afterText });
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      add("unchanged", a[i], b[j]); i += 1; j += 1;
    } else if (i < a.length && j < b.length && matrix[i + 1][j] === matrix[i][j + 1]) {
      add("changed", a[i], b[j]); i += 1; j += 1;
    } else if (j < b.length && (i === a.length || matrix[i][j + 1] >= matrix[i + 1][j])) {
      add("added", undefined, b[j]); j += 1;
    } else {
      add("removed", a[i], undefined); i += 1;
    }
  }
  return rows;
}

export function makeMarkdown(review: ReviewResult, diffs: DiffRow[]): string {
  const lines = [
    "# AI Contract Review: local reading report",
    "",
    `Source: ${review.sourceName}`,
    `Words: ${review.wordCount.toLocaleString("en-US")}`,
    `Clauses found: ${review.excerpts.length}`,
    "",
    "Rules-based reading aid only: not legal advice, not legal interpretation, not a signing recommendation.",
    "",
    "## Clause excerpts",
    "",
  ];
  for (const category of CLAUSE_CATEGORIES) {
    const matches = review.excerpts.filter((item) => item.category === category.id);
    lines.push(`### ${category.title} (${matches.length})`, "");
    if (!matches.length) lines.push("No matching wording found.", "");
    for (const item of matches) lines.push(`> ${item.text}`, "");
  }
  lines.push("## Version comparison", "");
  if (!diffs.length) lines.push("No comparison was run.", "");
  for (const row of diffs) {
    const label = row.kind[0].toUpperCase() + row.kind.slice(1);
    lines.push(`### ${label}`, "");
    if (row.before) lines.push(`Before: ${row.before}`, "");
    if (row.after) lines.push(`After: ${row.after}`, "");
  }
  return lines.join("\n");
}
