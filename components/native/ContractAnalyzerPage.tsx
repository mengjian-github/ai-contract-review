import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { Faq } from "@/components/Layout";
import dynamic from "next/dynamic";
import type { NativeRouteProps } from "./registry";
// Import the copy document directly: sanitizeProse flattens paragraph breaks.
import content from "@/content/contract-analyzer-110-kd27.json";
import inline from "./inline";
import CopySampleButton from "./CopySampleButton";
import { SAMPLE_CONTRACT } from "@/lib/sample-contract";
import { reviewText,
  compareText,
  amountPattern,
  datePattern,
  type ClauseExcerpt, CLAUSE_CATEGORIES } from "@/lib/contract-engine";
import { DEFAULT_UI_STRINGS } from "@/lib/ui-strings";

const ContractReader = dynamic(() => import("@/components/native/ContractReader"), {
  ssr: true,
  loading: () => null,
});

type Section = {
  id: string;
  title: string;
  body: string;
  bodyAfter?: string;
  items?: { title: string; body: string }[];
  faq?: { question: string; answer: string }[];
};
const sections = content.sections as Section[];

// Real engine output for the quoted sample, computed with the same code the
// reader runs in the browser — the table below is not hand-written.
const review = reviewText(SAMPLE_CONTRACT);

function categoryTitle(id: string): string {
  return CLAUSE_CATEGORIES.find((c) => c.id === id)?.title ?? id;
}

function clauseOf(excerpt: ClauseExcerpt): string {
  const prefix = SAMPLE_CONTRACT.slice(0, excerpt.end + 1);
  const numbered = [...prefix.matchAll(/(?:^|\n)(\d+)\.\s/g)];
  return numbered.length ? numbered[numbered.length - 1][1] : "—";
}

const intervalPattern = /\b\d+ days\b|\bone-year\b|\d+(?:\.\d+)?%/g;
const frequencyPattern = /\bmonthly\b|\bper month\b|\bquarterly\b|\bannually\b/gi;

function valuesOf(text: string): string[] {
  const found = [
    ...(text.match(new RegExp(amountPattern.source, "gi")) ?? []),
    ...(text.match(new RegExp(datePattern.source, "gi")) ?? []),
    ...(text.match(intervalPattern) ?? []),
  ];
  return [...new Set(found)];
}

type SampleRow = {
  clause: string;
  categories: string[];
  values: string[];
  frequency: string[];
  text: string;
};

const rows: SampleRow[] = [];
for (const excerpt of review.excerpts) {
  const existing = rows.find((row) => row.text === excerpt.text);
  if (existing) {
    const title = categoryTitle(excerpt.category);
    if (!existing.categories.includes(title)) {
      existing.categories.push(title);
    }
    continue;
  }
  rows.push({
    clause: clauseOf(excerpt),
    categories: [categoryTitle(excerpt.category)],
    values: valuesOf(excerpt.text),
    frequency: [...new Set(excerpt.text.match(frequencyPattern) ?? [])],
    text: excerpt.text,
  });
}
// The two-version demo: one date edited, everything else identical.
const EDITED_CONTRACT = SAMPLE_CONTRACT.replace(
  "begins on 1 March 2027",
  "begins on 15 March 2027",
);
const diff = compareText(SAMPLE_CONTRACT, EDITED_CONTRACT);
const changedRows = diff.filter((row) => row.kind !== "unchanged");
const unchangedCount = diff.length - changedRows.length;

function clauseOfText(text: string): string {
  const at = SAMPLE_CONTRACT.indexOf(text);
  if (at < 0) return "—";
  const numbered = [...SAMPLE_CONTRACT.slice(0, at + 1).matchAll(/(?:^|\n)(\d+)\.\s/g)];
  return numbered.length ? numbered[numbered.length - 1][1] : "—";
}

function markDate(text: string, date: string) {
  const at = text.indexOf(date);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark>{date}</mark>
      {text.slice(at + date.length)}
    </>
  );
}

function paragraphs(body: string, keyBase: string) {
  return body
    .split("\n\n")
    .filter(Boolean)
    .map((paragraph, index) => (
      <p key={`${keyBase}-${index}`} className="acr-prose__p">
        {inline(paragraph, `${keyBase}-${index}`)}
      </p>
    ));
}

export default function ContractAnalyzerPage({ config, route }: NativeRouteProps) {
  return (
    <div className="acr-page">
      <SiteHeader config={config} route={route.path} />
      <main id="main-content">
        <article itemScope itemType="https://schema.org/Article">
          <meta itemProp="inLanguage" content="en" />
          <link itemProp="mainEntityOfPage" href={route.path} />
          <header className="acr-row acr-row--tight">
            <div className="acr-shell acr-inner">
              <h1 className="acr-h1" itemProp="headline">{content.h1}</h1>
              <p className="acr-lede">{inline(content.heroText, "lede")}</p>
            </div>
          </header>
          <div className="acr-shell acr-tool-band">
            <div className="acr-tool-area" id="tool">
              <ContractReader strings={DEFAULT_UI_STRINGS} />
            </div>
          </div>
          <div className="acr-shell acr-inner acr-legal">
            {sections.map((section) => (
              <section key={section.id} id={section.id} className="acr-legal__section">
                <h2 className="acr-h2">{section.title}</h2>
                {paragraphs(section.body, section.id)}
                {section.items?.length ? (
                  <ol className="acr-steps">
                    {section.items.map((item) => (
                      <li key={item.title}><h3>{item.title}</h3><p>{inline(item.body, item.title)}</p></li>
                    ))}
                  </ol>
                ) : null}
                {section.id === "worked-example" ? (
                  <>
                    <p className="acr-smallprint">The reader&apos;s own demo document, quoted in full. <CopySampleButton text={SAMPLE_CONTRACT} /></p>
                    <pre className="reader-source-text" role="region" aria-label="Full sample contract text">{SAMPLE_CONTRACT}</pre>
                    <div className="ss-scroll">
                      <table className="acr-table">
                        <caption className="acr-table__caption">Reader output for the sample above: {rows.length} matching sentences, each with its clause number, group, extracted values and the verbatim sentence. A sentence that matches two groups appears once, with both groups named.</caption>
                        <thead><tr><th scope="col">Clause</th><th scope="col">Group</th><th scope="col">Extracted values</th><th scope="col">Frequency</th><th scope="col">Sentence from the contract</th></tr></thead>
                        <tbody>
                          {rows.map((row) => (
                            <tr key={row.text}>
                              <td>{row.clause}</td>
                              <td>{row.categories.join(", ")}</td>
                              <td>{row.values.length ? row.values.join(", ") : "—"}</td>
                              <td>{row.frequency.length ? row.frequency.join(", ") : "—"}</td>
                              <td>{row.text}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : null}
                {section.id === "verify-against-source" ? (
                  <div className="ss-scroll">
                    <table className="acr-table">
                      <caption className="acr-table__caption">
                        Compare output for the one-edit experiment: {changedRows.length} sentence changed, {unchangedCount} unchanged. The edited date is marked in each cell; every other sentence matched word for word.
                      </caption>
                      <thead><tr><th scope="col">Clause</th><th scope="col">Original draft</th><th scope="col">Edited draft</th></tr></thead>
                      <tbody>
                        {changedRows.map((row) => (
                          <tr key={row.id}>
                            <td>{clauseOfText(row.before ?? row.after ?? "")}</td>
                            <td>{markDate(row.before ?? "", "1 March 2027")}</td>
                            <td>{markDate(row.after ?? "", "15 March 2027")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                {section.bodyAfter ? paragraphs(section.bodyAfter, `${section.id}-after`) : null}
                {section.faq?.length ? <Faq items={section.faq} /> : null}
              </section>
            ))}
          </div>
        </article>
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
