import { DEFAULT_UI_STRINGS } from "@/lib/ui-strings";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import ContractReader from "@/components/native/ContractReader";
import type { NativeRouteProps } from "@/components/native/registry";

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

/** The home page's own abstract excerpt-tab graphic (no browser frame, no photo). */
function ExcerptTabs() {
  const tabs = [
    { y: 14, h: 20, w: 132 },
    { y: 44, h: 20, w: 96 },
    { y: 74, h: 20, w: 168 },
    { y: 104, h: 20, w: 118 },
  ];
  return (
    <svg
      className="acr-tabs-art"
      viewBox="0 0 240 150"
      role="img"
      aria-label="Abstract drawing of highlighted excerpt tabs on a page of contract text"
    >
      <rect x="0" y="0" width="240" height="150" rx="12" className="acr-tabs-art__page" />
      {[18, 92, 166].map((x) => (
        <rect key={x} x={x} y="12" width="34" height="126" className="acr-tabs-art__col" />
      ))}
      {tabs.map((t, i) => (
        <g key={t.y}>
          <rect x="10" y={t.y} width={t.w} height={t.h} rx="4" className="acr-tabs-art__tab" />
          <text x={t.w + 22} y={t.y + t.h - 5} className="acr-tabs-art__txt">
            {["Line 12", "Line 47", "Line 63", "Line 88"][i]}
          </text>
        </g>
      ))}
    </svg>
  );
}

function SectionProse({ title, body }: { title?: string; body: string }) {
  return (
    <div className="acr-prose">
      {title && <h2>{title}</h2>}
      <p>{inline(body, "p")}</p>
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

  return (
    <div className="acr-page">
      <SiteHeader config={config} route="/" />
      <main id="main-content">
        <div className="acr-shell acr-home-hero">
          <h1>{c.h1}</h1>
          <p className="acr-hero-text">
            Check dates, fees and renewal terms in an English contract.
          </p>
        </div>
        <div className="acr-shell acr-tool-band">
          <div className="acr-tool-area" id="tool">
            <ContractReader strings={DEFAULT_UI_STRINGS} />
          </div>
        </div>

        <div className="acr-shell acr-home-explain">
          <p className="acr-hero-text">{inline(c.heroText, "hero")}</p>
          <p className="acr-hero-link">
            New to renewal wording?{" "}
            <a href="/guides/auto-renewal-clause/">auto-renewal clause</a> explained, step by step.
          </p>
        </div>

        <div id="how-it-works" className="acr-shell acr-row acr-row--steps">
          <div className="acr-col acr-col--main">
            <div className="acr-prose">
              <h2>{section("how-it-works")?.title}</h2>
              <p>{inline(section("how-it-works")?.body ?? "", "hi-b")}</p>
            </div>
            <ol className="acr-steps">
              {section("how-it-works")?.steps?.map(({ title, body, example }) => (
                <li key={title}>
                  <h3>{title}</h3>
                  <p>{inline(body, title)}</p>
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
              ))}
            </ol>
          </div>
          <aside className="acr-col acr-col--aside">
            <figure className="acr-figure">
              <ExcerptTabs />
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
          <SectionProse title={section("ai-deep-review")?.title} body={section("ai-deep-review")?.body ?? ""} />
        </div>

        <div id="faq" className="acr-shell acr-row acr-row--faq">
          <div className="acr-col acr-col--lead">
            <SectionProse title={section("faq")?.title} body={section("faq")?.body ?? ""} />
          </div>
          <div className="acr-col acr-col--faq">
            <div className="acr-faq">
              {c.faq?.map((f) => (
                <details key={f.question}>
                  <summary>{f.question}</summary>
                  <p>{inline(f.answer, f.question)}</p>
                </details>
              ))}
            </div>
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
