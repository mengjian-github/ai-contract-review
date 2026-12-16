import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "@/components/native/registry";
import PlanCards from "./PlanCards";
import inline from "./inline";

function section(content: NativeRouteProps["content"], id: string) {
  return content.sections.find((s) => s.id === id);
}

export default function PricingPage({ route, content, config }: NativeRouteProps) {
  const plans = section(content, "plans");
  const comparison = section(content, "comparison");
  const trust = section(content, "trust");
  const faqSec = section(content, "faq");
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

        <section id="plans" className="acr-row acr-row--single">
          <div className="acr-shell">
            <h2 className="acr-h2">{plans?.title}</h2>
            <PlanCards body={plans?.body} />
          </div>
        </section>

        <section id="comparison" className="acr-row acr-row--single acr-row--alt">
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
                            ),
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="acr-smallprint">
                  Checked <time dateTime={table.lastCheckedAt}>{table.lastCheckedAt}</time>. Prices and
                  allowances are this site's own plan terms.
                </p>
              </>
            ) : null}
            {trust ? (
              <section id="trust" className="acr-trust">
                <h2 className="acr-h2">{trust.title}</h2>
                <p className="acr-smallprint">{inline(trust.body ?? "", "trust")}</p>
              </section>
            ) : null}
          </div>
        </section>

        <section id="faq" className="acr-row acr-row--single">
          <div className="acr-shell acr-inner">
            <h2 className="acr-h2">{faqSec?.title}</h2>
            <p className="acr-smallprint">{inline(faqSec?.body ?? "", "faq")}</p>
            <dl className="acr-faq">
              {(content.faq ?? []).map((f) => (
                <div className="acr-faq__item" key={f.question}>
                  <dt>{f.question}</dt>
                  <dd>{inline(f.answer, `faq-${f.question}`)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="acr-row acr-row--accent">
          <div className="acr-shell acr-inner acr-closing">
            <p>
              Judge the device tool with your own contract first — it runs in your browser and stays
              free, and a cloud deep read is one consented click on the same page when you want it.
            </p>
            <a className="acr-tool-link" href="/">
              Review my contract free
            </a>
          </div>
        </section>
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
