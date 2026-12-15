import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "@/components/native/registry";
import inline from "./inline";

type PlanItem = { title: string; body: string; badge?: string; price?: string; period?: string };

// The paid tiers launch later: this build is free-first (site-config
// freeFirstLaunch), so paid plan cards carry no checkout control today.
const COMING_SOON = new Set(["Plus — Recommended", "Plus, yearly", "Single Review"]);

function section(content: NativeRouteProps["content"], id: string) {
  return content.sections.find((s) => s.id === id);
}

export default function PricingPage({ route, content, config }: NativeRouteProps) {
  const plans = section(content, "plans");
  const comparison = section(content, "comparison");
  const items = (plans?.items ?? []) as PlanItem[];
  const table = comparison?.table;

  return (
    <div className="acr-page">
      <SiteHeader config={config} route={route.path} />
      <main id="main-content">
        <section className="acr-row acr-row--tight">
          <div className="acr-shell acr-inner">
            <h1 className="acr-h1">{content.h1}</h1>
            <p className="acr-lede">{inline(content.heroText, "lede")}</p>
          </div>
        </section>

        <section id="plans" className="acr-row acr-row--single acr-row--alt">
          <div className="acr-shell">
            <h2 className="acr-h2">{plans?.title}</h2>
            <p className="acr-smallprint">{inline(plans?.body ?? "", "plans")}</p>
            <div className="acr-plans">
              {items.map((item) => {
                const comingSoon = COMING_SOON.has(item.title);
                const recommended = item.title.includes("Recommended");
                return (
                  <article key={item.title} className={`acr-plan${recommended ? " acr-plan--featured" : ""}`}>
                    <h3 className="acr-plan__name">{item.title}</h3>
                    {item.badge ? <p className="acr-plan__badge">{item.badge}</p> : null}
                    {item.price ? (
                      <p className="acr-plan__price">
                        {item.price}
                        {item.period ? <span className="acr-plan__period"> — {item.period}</span> : null}
                      </p>
                    ) : null}
                    <p className="acr-plan__body">{inline(item.body, `plan-${item.title}`)}</p>
                    {comingSoon ? (
                      <p className="acr-plan__soon">
                        {recommended
                          ? "Coming soon — reviews run free until paid plans launch."
                          : item.title === "Plus, yearly"
                            ? "One payment covers the year — there is no monthly bill to manage or cancel."
                            : "No subscription behind it — nothing renews, so there is nothing to cancel."}
                      </p>
                    ) : (
                      <a className="acr-btn" href="/">
                        Start free
                      </a>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="comparison" className="acr-row acr-row--single">
          <div className="acr-shell">
            <h2 className="acr-h2">{comparison?.title}</h2>
            <p className="acr-smallprint">{inline(comparison?.body ?? "", "cmp")}</p>
            {table ? (
              <>
                <div className="ss-scroll" role="region" aria-label={table.caption} tabIndex={0}>
                  <table className="acr-table">
                    <caption className="sr-only">{table.caption}</caption>
                    <thead>
                      <tr>
                        <th scope="col">&nbsp;</th>
                        {table.columns.map((c) => (
                          <th scope="col" key={c}>
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.map((row) => (
                        <tr key={row.recordKey}>
                          {row.cells.map((cell, i) =>
                            i === 0 ? (
                              <th scope="row" key={i}>
                                {cell}
                              </th>
                            ) : (
                              <td key={i}>{cell}</td>
                            )
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="acr-smallprint">
                  Prices and limits are this site's own plan terms.
                </p>
              </>
            ) : null}
          </div>
        </section>

        <section id="faq" className="acr-row acr-row--alt">
          <div className="acr-shell acr-inner">
            <h2 className="acr-h2">{section(content, "faq")?.title}</h2>
            <p className="acr-smallprint">{inline(section(content, "faq")?.body ?? "", "faq")}</p>
            <dl className="acr-faq">
              {(content.faq ?? []).map((f, i) => (
                <div className="acr-faq__item" key={f.question}>
                  <dt>Q{i + 1}. {f.question}</dt>
                  <dd>{inline(f.answer, `faq-${i}`)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="acr-row acr-row--accent">
          <div className="acr-shell acr-inner acr-closing">
            <p>
              Try the reader with your own contract first — it runs in your browser and stays free, and the
              AI deep review is one click on the same page when you want it.
            </p>
            <a className="acr-btn" href="/">
              Review my contract free
            </a>
          </div>
        </section>
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
