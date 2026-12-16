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

function SectionProse({ title, body }: { title?: string; body: string }) {
  return (
    <div className="acr-prose">
      {title && <h2>{title}</h2>}
      <p>{inline(body, "p")}</p>
    </div>
  );
}

/** One row of the home page's sections, picked by the section's id. */
function HomeSection({
  id,
  title,
  body,
  steps,
  items,
}: {
  id: string;
  title: string;
  body: string;
  steps?: Array<{ title: string; body: string }>;
  items?: Array<Inline>;
}) {
  if (id === "tool") {
    return (
      <section className="acr-row acr-row--toolprose" id="tool-section" aria-labelledby="tool-heading">
        <SectionProse title={title} body={body} />
      </section>
    );
  }
  if (id === "how-it-works" && steps) {
    return (
      <section className="acr-row acr-row--steps" id="how-it-works">
        <SectionProse title={title} body={body} />
        <ol className="acr-steps">
          {steps.map((s, i) => (
            <li key={s.title}>
              <span className="acr-step__num" aria-hidden="true">
                {i + 1}
              </span>
              <div>
                <h3>{s.title}</h3>
                <p>{inline(s.body, s.title)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    );
  }
  if (id === "limits" && items) {
    return (
      <section className="acr-row acr-row--limits" id="limits">
        <SectionProse title={title} body={body} />
        <div className="acr-boundary-list">
          {items.map((it) => (
            <div className="acr-boundary" key={it.title}>
              <span className="acr-boundary__tag" aria-hidden="true" />
              <div>
                <h3>{it.title}</h3>
                <p>{inline(it.body ?? "", it.title)}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }
  return (
    <section className="acr-row acr-row--generic">
      <SectionProse title={title} body={body} />
    </section>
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
      steps?: Array<{ title: string; body: string }>;
      items?: Array<Inline>;
    }>;
    faq?: Array<{ question: string; answer: string }>;
  };

  return (
    <div className="acr-page">
      <SiteHeader config={config} route="/" />
      <main id="main-content">
        <div className="acr-shell acr-home-hero">
          <h1>{c.h1}</h1>
          <p className="acr-home-hero__lead">{inline(c.heroText, "lead")}</p>
        </div>
        <div className="acr-shell acr-tool-band">
          <div className="acr-tool-area" id="tool">
            <ContractReader strings={DEFAULT_UI_STRINGS} />
          </div>
          <p className="acr-tool-note">Your free read stays on this device.</p>
        </div>
        <div className="acr-shell acr-body">
          {c.sections.map((s) => (
            <HomeSection key={s.id} {...s} />
          ))}
          <section className="acr-row acr-row--faq" id="faq">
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
          </section>
          <section className="acr-closing">
            <a className="acr-tool-link" href="#tool">
              Read a contract now
            </a>
          </section>
        </div>
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
