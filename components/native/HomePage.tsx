import { Fragment } from "react";
import { DEFAULT_UI_STRINGS } from "@/lib/ui-strings";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { Faq } from "@/components/Layout";
import dynamic from "next/dynamic";
import type { NativeRouteProps } from "@/components/native/registry";

const ContractReader = dynamic(() => import("@/components/native/ContractReader"), {
  ssr: true,
  loading: () => null,
});

type Inline = { title?: string; body: string };

/** Render the copy's markdown-style [label](href) links without an md library. */
function inline(text: string, keyBase?: string) {
  const parts = text.split(/(\[[^\]]+\]\([^)]+\))/g);
  return parts.map((part, i) => {
    const match = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (!match) return <span key={`${keyBase}-${i}`}>{part}</span>;
    return (
      <a key={`${keyBase}-${i}`} href={match[2]}>
        {match[1]}
      </a>
    );
  });
}

const LONG_CLAUSE = 26; // words: a longer clause is broken where the copy itself offers a break
const LONG_PARAGRAPH = 35; // words: a longer paragraph becomes a lead line plus points

const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Split copy into sentences, keeping a closing quote or bracket with the sentence before it. */
function sentences(text: string) {
  return text
    .split(/(?<=[.!?][”"’')\]]?)\s+(?=[A-Z])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitOnAnd(clause: string): string[] {
  if (wordCount(clause) <= LONG_CLAUSE) return [clause];
  const at = clause.indexOf(", and ");
  if (at < 0) return [clause];
  return [clause.slice(0, at).trim(), ...splitOnAnd(clause.slice(at + 6).trim())];
}

/** Break one long sentence at its first colon, then at ", and", so each part stays short. */
function clauses(sentence: string): string[] {
  if (wordCount(sentence) <= LONG_CLAUSE) return [sentence];
  const colon = sentence.indexOf(": ");
  if (colon < 0) return splitOnAnd(sentence);
  return [sentence.slice(0, colon + 1).trim(), ...splitOnAnd(sentence.slice(colon + 2).trim())];
}

/** Short paragraphs stay prose; a long one becomes a lead line plus a list of its points. */
function ScanProse({ text, keyBase }: { text: string; keyBase: string }) {
  return (
    <>
      {dedupeRepeatedClaims(
        text
          .split("\n\n")
          .map((para) => para.trim())
          .filter(Boolean)
      )
        .map((para, i) => {
          if (wordCount(para) <= LONG_PARAGRAPH) {
            return <p key={i}>{inline(para, `${keyBase}-p${i}`)}</p>;
          }
          const [lead, ...points] = sentences(para).flatMap(clauses);
          return (
            <Fragment key={i}>
              <p>{inline(lead, `${keyBase}-l${i}`)}</p>
              {points.length > 0 && (
                <ul className="acr-points">
                  {points.map((point, j) => (
                    <li key={j}>{inline(point, `${keyBase}-${i}-${j}`)}</li>
                  ))}
                </ul>
              )}
            </Fragment>
          );
        })}
    </>
  );
}

const CLAUSE_KINDS = [
  { re: /payments?\b/i, key: "payments" },
  { re: /dates?\b/i, key: "dates" },
  { re: /renewal|renew/i, key: "renewal" },
  { re: /termination|terminat/i, key: "termination" },
];

/** The topic keys a sentence states about a list of what the tool extracts. */
function topicKeys(sentence: string): string[] {
  const head = sentence.split(":")[0];
  return CLAUSE_KINDS.filter(({ re }) => re.test(head)).map(({ key }) => key);
}

/**
 * Drop a sentence when an earlier paragraph already made the same claim —
 * the reader states each claim once; the FAQ's one-line restatement of a
 * section's claim is what gets removed, never the section itself.
 */
function dedupeRepeatedClaims(paragraphs: string[]): string[] {
  const seen = new Set<string>();
  return paragraphs.filter((para) => {
    const claims: string[] = [];
    for (const sentence of sentences(para)) {
      const keys = topicKeys(sentence);
      if (keys.length >= 3 && keys.every((key) => seen.has(key))) return false;
      claims.push(...keys);
    }
    claims.forEach((key) => seen.add(key));
    return true;
  });
}

function SectionProse({ title, body }: { title?: string; body: string }) {
  return (
    <div className="acr-prose">
      {title && <h2>{title}</h2>}
      <ScanProse text={body} keyBase={title ?? "s"} />
    </div>
  );
}

export default function HomePage({ content, config }: NativeRouteProps) {
  const c = content as unknown as {
    h1: string;
    heroText: string;
    sections: Array<{
      id: string;
      title: string;
      body: string;
      steps?: Array<{ title: string; body: string; example?: {
        title: string; original: string; excerpt: string; question: string; answer: string;
      } }>;
      items?: Array<Inline>;
      faq?: Array<{ question: string; answer: string }>;
      table?: {
        caption: string;
        columns: string[];
        rows: Array<{ cells: string[]; observedAt?: string }>;
        lastCheckedAt?: string;
      };
    }>;
    faq?: Array<{ question: string; answer: string }>;
  };
  const section = (id: string) => c.sections.find((s) => s.id === id);
  const deep = section("ai-deep-review");
  const deepTable = deep?.table;

  return (
    <div className="acr-page">
      <SiteHeader config={config} route="/" />
      <main id="main-content">
        <div className="acr-shell acr-home-hero">
          <h1>{c.h1}</h1>
          <p className="acr-hero-text">
            Check dates, fees and renewal terms in an English contract.
          </p>
          <div className="acr-hero-cta">
            <a className="acr-tool-link" href="#tool">Review a contract now</a>
          </div>
        </div>
        <div className="acr-shell acr-tool-band">
          <div className="acr-tool-area" id="tool">
            <ContractReader strings={DEFAULT_UI_STRINGS} />
          </div>
        </div>

        <div id="how-it-works" className="acr-shell acr-row acr-row--steps">
          <div className="acr-col acr-col--main">
            <div className="acr-prose">
              <h2>{section("how-it-works")?.title}</h2>
              <p>{inline(section("how-it-works")?.body ?? "", "hi-b")}</p>
            </div>
            <ol className="acr-steps">
              {section("how-it-works")?.steps?.map(({ title, body, example }) => {
                const [lead, ...points] = sentences(body);
                return (
                <li key={title}>
                  <h3>{inline(title, `${title}-t`)}</h3>
              <p>{inline(lead ?? "", `${title}-lead`)}</p>
                  {points.length > 0 && (
                    <ul className="acr-step-points">
                      {points.map((point, i) => (
                        <li key={i}>{inline(point, `${title}-${i}`)}</li>
                      ))}
                    </ul>
                  )}
                  {example && (
                    <>
                      <h4>{example.title}</h4>
                      <dl className="renewal-example">
                        {example.original !== example.excerpt && (
                          <><dt>Original sentence</dt><dd>{example.original}</dd></>
                        )}
                        <dt>Auto-renewal excerpt</dt><dd>{example.excerpt}</dd>
                      </dl>
                      <h4>{example.question}</h4>
                      <p>{example.answer}</p>
                    </>
                  )}
                </li>
                );
              })}
            </ol>
          </div>
          <aside className="acr-col acr-col--aside">
            <figure className="acr-figure">
              <img
                className="acr-tabs-art"
                src="/images/source-tab-index.png"
                alt="Drawing of four index tabs on one source document, one tab marking a highlighted passage of contract text"
                width={480}
                height={300}
              />
              <figcaption>
                Every finding comes back as a highlighted excerpt with the page text it
                came from, so you can check each line in your own document.
              </figcaption>
              <a href="/guides/auto-renewal-clause/">Auto-renewal clause explained</a>
            </figure>
          </aside>
        </div>

        <div id="boundaries" className="acr-shell acr-row acr-row--boundaries">
          <div className="acr-col acr-col--lead">
            <SectionProse title={section("boundaries")?.title} body={section("boundaries")?.body ?? ""} />
          </div>
          <div className="acr-col acr-col--cards">
            <div className="acr-boundary-list">
              {section("boundaries")?.items?.map((it) => (
                <div className="acr-boundary" key={it.title}>
                  <span className="acr-boundary__tag" aria-hidden="true" />
                  <div>
                    <h3>{it.title}</h3>
                    <p>{inline(it.body ?? "", it.title)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div id="compare" className="acr-shell acr-row acr-row--compare">
          <div className="acr-col acr-col--lead">
            <SectionProse title={section("compare")?.title} body={section("compare")?.body ?? ""} />
          </div>
          <div className="acr-col acr-col--table">
            <div className="ss-scroll" role="region" aria-label={section("compare")?.table?.caption} tabIndex={0}>
            <table className="acr-table">
              <caption className="acr-table__caption">
                {section("compare")?.table?.caption}
              </caption>
              <thead>
                <tr>
                  {section("compare")?.table?.columns.map((col) => <th scope="col" key={col}>{col}</th>)}
                </tr>
              </thead>
              <tbody>
                {section("compare")?.table?.rows.map((r) => (
                  <tr key={r.cells[0]}>
                    {r.cells.map((cell, i) => (
                      <td key={i} data-th={section("compare")?.table?.columns[i]}>
                        {i === 0 ? cell : cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        </div>

        <div id="ai-deep-review" className="acr-shell acr-deep">
          <div className="acr-prose">
            <h2>{inline(deep?.title ?? "", "deep-title")}</h2>
            <ScanProse text={deep?.body ?? ""} keyBase="deep" />
            {deepTable && (
              <div className="ss-scroll acr-deep__table" role="region" aria-label={deepTable.caption} tabIndex={0}>
                <table className="acr-table">
                  <caption className="acr-table__caption">{deepTable.caption}</caption>
                  <thead>
                    <tr>
                      {deepTable.columns.map((col) => <th scope="col" key={col}>{col}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {deepTable.rows.map((r) => (
                      <tr key={r.cells[0]}>
                        {r.cells.map((cell, i) => (
                          <td key={i} data-th={deepTable.columns[i]}>{inline(cell, `deep-${r.cells[0]}-${i}`)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div id="faq" className="acr-shell acr-row acr-row--faq">
          <div className="acr-col acr-col--lead">
            <SectionProse title={section("faq")?.title} body={section("faq")?.body ?? ""} />
          </div>
          <div className="acr-col acr-col--faq">
            <Faq
              items={(section("faq")?.faq ?? []).map((f: { question: string; answer: string }, i: number) => ({
                question: f.question,
                answer: f.answer,
                key: `home-faq-${i}`,
              }))}
            />
            <p className="acr-faq-cta">
              More questions? The <a href="/pricing/">pricing page</a> has the full list.
            </p>
          </div>
        </div>

        <div id="closing" className="acr-shell acr-closing">
          <SectionProse title={section("closing")?.title} body={section("closing")?.body ?? ""} />
          <a className="acr-tool-link" href="#tool">
            Read a contract now
          </a>
          <small>Last updated <time dateTime="2026-12-16">16 December 2026</time></small>
        </div>
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
