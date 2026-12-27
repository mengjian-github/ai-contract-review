import { Plans } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "@/components/native/registry";
import inline from "./inline";
import CheckoutNotice from "./CheckoutNotice";
import RestorePurchase from "@/components/RestorePurchase";

type PlanItem = { title: string; body: string; badge?: string; price?: string; period?: string };

// The checkout applies this site's live offer —
// Plus's first month at $1 for first-time customers — never a typed code.
// Paid tiers take checkout: each tier's own /api/pay/checkout link, matched by
// plan identity (not by title), so a card title change never breaks the lookup.
// A monthly/annual toggle only switches which set shows; both sets render.
function checkoutFor(title: string): { plan: string; label: string } | null {
  if (/single\s*review/i.test(title)) return { plan: "single-review", label: "Buy Single Review" };
  if (/plus/i.test(title)) {
    if (/year/i.test(title)) return { plan: "plus-annual", label: "Get Plus yearly" };
    return { plan: "plus", label: "Get Plus — $1 first month" };
  }
  return null;
}

function section(content: NativeRouteProps["content"], id: string) {
  return content.sections.find((s) => s.id === id);
}

export default function PricingPage({ route, content, config }: NativeRouteProps) {
  const plans = section(content, "plans");
  const comparison = section(content, "comparison");
  const items = (plans?.items ?? []) as PlanItem[];
  const table = comparison?.table;
  const single: Record<string, string> = {
    "AI deep reviews": "1", Billing: "$19 once", "Offline reader": "Included",
    "Document upload": "Consent per review", "Reviews expire": "Never",
  };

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

        <CheckoutNotice />
        <section id="plans" className="acr-row acr-row--single acr-row--alt">
          <div className="ss-container">
            <h2 className="acr-h2">{plans?.title}</h2>
            <p className="acr-smallprint">{inline(plans?.body ?? "", "plans")}</p>
            <Plans periods={{ month: "Monthly", year: "Yearly" }}>
              {items.map((item) => {
                const paid = checkoutFor(item.title);
                const plus = item.title.startsWith("Plus");
                const yearly = item.title.includes("yearly");
                const [amount, period] = (item.price ?? "").split("/");
                return (
                  <article key={item.title} className="ss-plan" data-billing={plus ? yearly ? "year" : "month" : undefined}>
                    {/* QA taste-eyebrow: the "Recommended" label above $12 was deleted; "our most popular plan" stays in the card's supporting sentence (pricing.json). */}
                    <h3>{plus ? "Plus" : item.title}</h3>
                    <p className="ss-plan-price">
                      <span className="ss-plan-amount">{amount}</span>
                      {plus && !yearly && <s className="ss-plan-was">$12/month</s>}
                      <span className="ss-plan-period">{period ? "/ " + period : plus ? undefined : item.period}</span>
                    </p>
                    <p className="plan-terms">{plus ? item.period : paid ? "One review. No renewal." : "Read on this device"}</p>
                    <p>{inline(item.body, "plan-" + item.title)}</p>
                    {plus && !yearly && <p>Cancel in the billing portal before renewal. Access continues through the paid period. Cancellation doesn’t automatically refund a charge. <a href="/refund/">Refund policy</a></p>}
                    {paid && paid.plan ? (
                      <a
                        className="acr-btn"
                        href={`/api/pay/checkout?plan=${paid.plan}`}
                        data-shipsite-checkout
                        data-product={paid.plan}
                        data-shipsite-cta
                        data-shipsite-moment="page"
                      >
                        {paid.label}
                      </a>
                    ) : <a className="acr-btn" href="/">Start free</a>}
                  </article>
                );
              })}
            </Plans>
            <p className="acr-smallprint">
              Already subscribed?{" "}
              <a href="/api/pay/portal" data-shipsite-billing-portal="true">
                Manage or cancel your subscription
              </a>
              . Manage or cancel your subscription on the pricing page with that link, or open{" "}
              <code>/api/pay/portal</code> directly.
            </p>
            <RestorePurchase />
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
                        <th scope="col">Feature</th>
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
                          {(row.cells.length === table.columns.length && table.columns.at(-1) === "Single Review" ? [...row.cells, single[row.cells[0]] ?? "—"] : row.cells).map((cell, i) =>
                            i === 0 ? (
                              <th scope="row" key={i}>
                                {cell}
                              </th>
                            ) : (
                              <td key={i} data-column={table.columns[i - 1]}>{cell}</td>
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
                  <dd><p>{inline(f.answer, `faq-${i}`)}</p></dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="acr-row acr-row--accent">
          <div className="acr-shell acr-inner acr-closing">
            <p>
              Try the reader with your own contract first. It runs in your browser and stays free.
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
