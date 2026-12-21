import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";
import ContractReader from "./ContractReader";
import { DEFAULT_UI_STRINGS } from "@/lib/ui-strings";
import { renderCopy, inline } from "@/lib/copy";
import { CLAUSE_CATEGORIES, reviewText } from "@/lib/contract-engine";

type Item = { title?: string; body?: string };
type SectionCopy = NativeRouteProps["content"]["sections"][number];

const SAMPLE_CLAUSE =
  "5. Renewal. This Agreement automatically renews for successive one-year terms unless either party gives written notice of non-renewal at least 60 days before the renewal date.";

/** One real hit, computed by the same engine the reader runs, shown as the reader shows it. */
function ExcerptFigure() {
  const result = reviewText(SAMPLE_CLAUSE, "Consulting Agreement, clause 5");
  const hit = result.excerpts.find((excerpt) => excerpt.category === "renewal") ?? result.excerpts[0];
  if (!hit) return null;
  const label = CLAUSE_CATEGORIES.find((category) => category.id === hit.category)?.title ?? "Automatic renewal";
  return (
    <figure className="acr-hit">
      <figcaption>One hit from a sample clause, as the reader shows it</figcaption>
      <p className="acr-hit__label">{label}</p>
      <blockquote className="acr-hit__excerpt">{hit.text}</blockquote>
      <p className="acr-hit__source">Source: Consulting Agreement, clause 5</p>
    </figure>
  );
}

/** The reader runs on your device; a file leaves it only when a paid cloud review is started. */
function BoundaryFigure() {
  return (
    <figure className="acr-boundary">
      <svg viewBox="0 0 420 220" role="img" aria-labelledby="acr-boundary-title acr-boundary-desc">
        <title id="acr-boundary-title">Where your contract is processed</title>
        <desc id="acr-boundary-desc">Your contract, the reader and the findings stay inside your browser. A file is sent to this site's servers only when you start a paid cloud review.</desc>
        <rect x="2" y="2" width="246" height="216" rx="12" fill="#ffffff" stroke="#145344" strokeWidth="2" />
        <text x="22" y="34" fontSize="15" fontWeight="600" fill="#132622">Your device</text>
        <text x="22" y="54" fontSize="12" fill="#46544f">Your browser</text>
        <rect x="22" y="72" width="206" height="36" rx="8" fill="#e3ece8" />
        <text x="36" y="95" fontSize="13" fill="#132622">Your contract file</text>
        <rect x="22" y="118" width="206" height="36" rx="8" fill="#145344" />
        <text x="36" y="141" fontSize="13" fontWeight="600" fill="#ffffff">The reader</text>
        <rect x="22" y="164" width="206" height="36" rx="8" fill="#f8efd9" />
        <text x="36" y="187" fontSize="13" fill="#132622">Findings and exports</text>
        <path d="M250 136h34" stroke="#7a5208" strokeWidth="2" strokeDasharray="5 5" />
        <path d="M280 130l8 6-8 6" fill="none" stroke="#7a5208" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="290" y="84" width="128" height="104" rx="12" fill="none" stroke="#7a5208" strokeWidth="2" strokeDasharray="6 5" />
        <text x="304" y="112" fontSize="13" fontWeight="600" fill="#132622">Our servers</text>
        <text x="304" y="134" fontSize="12" fill="#46544f">Only when you start</text>
        <text x="304" y="151" fontSize="12" fill="#46544f">a paid cloud review</text>
      </svg>
      <figcaption>Free reading stays inside your browser. A file leaves your device only when you start a paid cloud review.</figcaption>
    </figure>
  );
}

function Prose({ text, keyBase }: { text?: string; keyBase: string }) {
  if (!text) return null;
  return <>{text.split("\n\n").filter(Boolean).map((p, i) => <p key={`${keyBase}-${i}`}>{inline(p, `${keyBase}-${i}`)}</p>)}</>;
}

function Steps({ items, keyBase }: { items: Item[]; keyBase: string }) {
  return (
    <ol className="acr-steps">
      {items.map((item, i) => (
        <li key={item.title ?? i}>
          <span className="acr-steps__n" aria-hidden="true">{i + 1}</span>
          <h3>{item.title}</h3>
          <p>{inline(item.body ?? "", `${keyBase}-${i}`)}</p>
        </li>
      ))}
    </ol>
  );
}

function Section({ section, children }: { section: SectionCopy; children: React.ReactNode }) {
  return (
    <section id={section.id} className="acr-row">
      <div className="acr-shell acr-inner">{children}</div>
    </section>
  );
}

/**
 * The home page: the reader on its own stage under the tool's name, then the short answer,
 * what the reader finds (with one real hit), what it does not do, where the file is processed,
 * the questions, and the closing line back to the reader. Sections render in the order of
 * content/home.json; the questions sit before the closing action.
 */
export default function HomePage({ content, config }: NativeRouteProps) {
  const sections = content.sections;
  const closingIndex = sections.findIndex((s) => s.id === "closing");
  const beforeClosing = closingIndex === -1 ? sections : sections.slice(0, closingIndex);
  const closing = closingIndex === -1 ? undefined : sections[closingIndex];

  const render = (s: SectionCopy) => {
    const items = (s.items ?? []) as Item[];
    switch (s.id) {
      case "how-it-works":
        return (
          <Section key={s.id} section={s}>
            <div className="acr-answer">
              <h2 className="acr-h2">{s.title}</h2>
              <Prose text={s.body} keyBase={s.id} />
              {items.length ? <Steps items={items} keyBase={s.id} /> : null}
            </div>
          </Section>
        );
      case "what-it-finds":
        return (
          <Section key={s.id} section={s}>
            <div className="acr-split">
              <div className="acr-split__text">
                <h2 className="acr-h2">{s.title}</h2>
                <Prose text={s.body} keyBase={s.id} />
                <dl className="acr-defs">
                  {items.map((item, i) => (
                    <div key={item.title ?? i}>
                      <dt>{item.title}</dt>
                      <dd>{inline(item.body ?? "", `${s.id}-${i}`)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="acr-split__aside">
                <ExcerptFigure />
              </div>
            </div>
          </Section>
        );
      case "limitations":
        return (
          <Section key={s.id} section={s}>
            <div className="acr-answer">
              <h2 className="acr-h2">{s.title}</h2>
              <Prose text={s.body} keyBase={s.id} />
              <dl className="acr-defs acr-defs--rows">
                {items.map((item, i) => (
                  <div key={item.title ?? i}>
                    <dt>{item.title}</dt>
                    <dd>{inline(item.body ?? "", `${s.id}-${i}`)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </Section>
        );
      case "why-local":
        return (
          <Section key={s.id} section={s}>
            <div className="acr-split">
              <div className="acr-split__text">
                <h2 className="acr-h2">{s.title}</h2>
                <Prose text={s.body} keyBase={s.id} />
                <dl className="acr-defs">
                  {items.map((item, i) => (
                    <div key={item.title ?? i}>
                      <dt>{item.title}</dt>
                      <dd>{inline(item.body ?? "", `${s.id}-${i}`)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="acr-split__aside">
                <BoundaryFigure />
              </div>
            </div>
          </Section>
        );
      default:
        return (
          <Section key={s.id} section={s}>
            <div className="acr-answer">
              <h2 className="acr-h2">{s.title}</h2>
              <Prose text={s.body} keyBase={s.id} />
            </div>
          </Section>
        );
    }
  };

  return (
    <div className="acr-page">
      <SiteHeader config={config} route="/" />
      <main id="main-content">
        <section className="acr-stage" aria-labelledby="acr-tool-title">
          <div className="acr-shell">
            <h1 id="acr-tool-title" className="acr-stage__title">{content.h1}</h1>
            <div className="acr-workbench" id="tool">
              <ContractReader strings={DEFAULT_UI_STRINGS} />
            </div>
          </div>
        </section>

        <div className="acr-shell acr-inner acr-lede-block">
          <p className="acr-lede">{renderCopy(content.heroText)}</p>
          {content.ctas?.length ? (
            <p className="acr-lede-links">
              {content.ctas.map((cta) => (
                <a key={cta.href} href={cta.href} className={cta.primary ? "ss-primary" : "ss-secondary"}>{cta.label}</a>
              ))}
            </p>
          ) : null}
        </div>

        {beforeClosing.map(render)}

        {content.faq?.length ? (
          <section id="faq" className="acr-row acr-row--alt">
            <div className="acr-shell acr-inner acr-answer">
              <h2 className="acr-h2">Questions before you start</h2>
              <div className="acr-faq">
                {content.faq.map((item) => (
                  <details key={item.question}>
                    <summary>{item.question}</summary>
                    <div className="acr-faq__body">{renderCopy(item.answer)}</div>
                  </details>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {closing ? (
          <section id={closing.id} className="acr-row acr-row--accent">
            <div className="acr-shell acr-inner acr-closing">
              <h2 className="acr-h2">{closing.title}</h2>
              <Prose text={closing.body} keyBase={closing.id} />
              <a className="acr-closing__link" href="#tool">Review a contract now</a>
            </div>
          </section>
        ) : null}
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
