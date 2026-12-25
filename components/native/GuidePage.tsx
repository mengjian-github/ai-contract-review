import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "./registry";
// Preserve the paragraph and blockquote boundaries that sanitizeProse flattens.
import content from "@/content/guides-auto-renewal-clause.json";
import inline from "./inline";

export default function GuidePage({ config, route }: NativeRouteProps) {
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
            {content.sections.map(s => (
              <section key={s.id} id={s.id} className="acr-legal__section">
                <h2 className="acr-h2">{s.title}</h2>
                {s.body.split("\n\n").filter(p => p && !p.startsWith("<div itemscope")).map((p, i) => p.startsWith("> ") ? (
                  <blockquote className="acr-figure" key={i}>{p.slice(2)}</blockquote>
                ) : p.startsWith("### ") ? (
                  <h3 key={i}>{p.slice(4)}</h3>
                ) : (
                  <p key={i} className="acr-prose__p">{inline(p, `${s.id}-${i}`)}</p>
                ))}
                {s.id === "worked-example" ? (
                  <figure className="acr-figure acr-timeline" aria-label="Timeline of the worked example: notice deadline May 31, 2027, 30 calendar days before the June 30, 2027 expiry">
                    <div className="acr-timeline__track" aria-hidden="true">
                      <span className="acr-timeline__node is-deadline"><strong>May 31, 2027</strong><small>Latest receipt date for notice</small></span>
                      <span className="acr-timeline__link">
                        <span className="acr-timeline__days">← 30 calendar days</span>
                      </span>
                      <span className="acr-timeline__node is-expiry"><strong>June 30, 2027</strong><small>Current term expires, then auto-renews</small></span>
                    </div>
                    <figcaption>Count back from expiry, not from the day you signed: May 31, 2027 is the latest receipt date under this teaching clause.</figcaption>
                  </figure>
                ) : null}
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
