import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";
import { Fragment } from "react";
import content from "@/content/compare-best-ai-contract-review-software.json";
import inline from "./inline";

type Section = { id: string; title: string; body: string; items?: { title: string; body: string }[] };
const sections = content.sections as Section[];

export default function CompareGuidePage({ config, route }: NativeRouteProps) {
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
          <div className="acr-shell acr-inner acr-legal">
            {sections.map(s => (
              <section key={s.id} id={s.id} className="acr-legal__section">
                <h2 className="acr-h2">{s.title}</h2>
                {s.body.split("\n\n").filter(p => p && !p.startsWith("<div itemscope")).map((p, i) => p.startsWith("> ") ? (
                  <blockquote className="acr-figure" key={i}>{p.slice(2)}</blockquote>
                ) : p.startsWith("### ") ? (
                  <h3 key={i}>{p.slice(4)}</h3>
                ) : p.split("\n").every(line => /^- \S/.test(line)) ? (
                  <ul key={i} className="acr-prose__p" style={{ paddingInlineStart: "1.3em", listStyle: "disc outside" }}>
                    {p.split("\n").map((line, n) => {
                      const body = line.slice(2);
                      const label = body.match(/^\*\*([^*]+)\*\*(.*)$/);
                      const key = `${s.id}-${i}-${n}`;
                      return (
                        <li key={key} style={n ? { marginBlockStart: "0.65em" } : undefined}>
                          {label ? <><strong>{label[1]}</strong>{inline(label[2], key)}</> : inline(body, key)}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <Fragment key={i}>
                    <p className="acr-prose__p">{inline(p, `${s.id}-${i}`)}</p>
                    {s.id === "capability-comparison" && i === 0 ? (
                      <div className="ss-scroll">
                        <table className="acr-table" aria-label="Capability comparison between the free browser-local reader and paid add-ins and cloud platforms">
                          <thead>
                            <tr><th scope="col">Capability</th><th scope="col">Free browser-local reader</th><th scope="col">Paid add-ins and cloud platforms</th></tr>
                          </thead>
                          <tbody>
                            <tr><th scope="row">Clause extraction</th><td>Amounts, dates, renewal and termination language for the document in front of you</td><td>Adds precedent comparison and cross-document search over a clause library</td></tr>
                            <tr><th scope="row">Document privacy</th><td>Parsing code runs in the browser; the file never leaves the device</td><td>The file is uploaded to the vendor&rsquo;s infrastructure; its retention terms apply</td></tr>
                            <tr><th scope="row">Workflow fit</th><td>The individual signer&rsquo;s fast, account-free second pass</td><td>Redlines inside Word and shared review state for teams</td></tr>
                            <tr><th scope="row">Setup effort</th><td>A browser tab</td><td>An install and an account, or vendor onboarding</td></tr>
                            <tr><th scope="row">Language-model layer</th><td>None</td><td>Optional; can paraphrase instead of quoting the clause</td></tr>
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </Fragment>
                ))}
                {s.items?.length ? (
                  <ol className="acr-steps">
                    {s.items.map(item => (
                      <li key={item.title}><h3>{item.title}</h3><p>{inline(item.body, item.title)}</p></li>
                    ))}
                  </ol>
                ) : null}
              </section>
            ))}
            <p className="acr-prose__p"><a href="/terms/">Terms of use</a> · <a href="/privacy/">Privacy policy</a></p>
          </div>
        </article>
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
