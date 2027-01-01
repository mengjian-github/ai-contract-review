import { Plans } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "@/components/native/registry";
import inline from "./inline";
import CheckoutNotice from "./CheckoutNotice";
import RestorePurchase from "@/components/RestorePurchase";
import PlanSizePicker, { type PlanSize } from "@/components/native/PlanSizePicker";

type PlanItem = { title: string; body: string; badge?: string; price?: string; period?: string };

// Paid tiers take checkout: each tier's own /api/pay/checkout link. Plus lists
// its monthly and yearly sizes as selectable rows; the column keeps one buy
// button that follows the selected row (PlanSizePicker). The checkout applies
// this site's live offer — Plus's first month at $1 for first-time customers.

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

  const freeItem = items.find((i) => i.title === "Free");
  const plusMonthly = items.find((i) => /plus/i.test(i.title) && !/year/i.test(i.title));
  const plusYearly = items.find((i) => /plus/i.test(i.title) && /year/i.test(i.title));
  const singleItem = items.find((i) => /single/i.test(i.title));

  const plusSizes: PlanSize[] = [
    {
      product: "plus",
      reviews: "10 AI deep reviews a month",
      reviewCount: 10,
      price: (
        <>
          <span className="acr-plan-size__amount">$1</span> first month, then $12/month
        </>
      ),
      priceUsd: 12,
      perReview: "$1.20 per review",
      perReviewUsd: 1.2,
      note: plusMonthly?.period,
    },
    {
      product: "plus-annual",
      reviews: "10 AI deep reviews a month",
      reviewCount: 10,
      price: (
        <>
          <span className="acr-plan-size__amount">$120</span> /year
        </>
      ),
      priceUsd: 120,
      perReview: "$1.00 per review",
      perReviewUsd: 1,
      note: [plusYearly?.body, plusYearly?.period].filter(Boolean).join(" "),
    },
  ];

  const singleSizes: PlanSize[] = [
    {
      product: "single-review",
      reviews: "1 AI deep review",
      reviewCount: 1,
      price: (
        <>
          <span className="acr-plan-size__amount">$19</span> once
        </>
      ),
      priceUsd: 19,
      perReview: "$19 per review",
      perReviewUsd: 19,
    },
  ];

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
            <Plans>
              <article className="ss-plan">
                <h3>Free</h3>
                <p className="ss-plan-price">
                  <span className="ss-plan-amount">{freeItem?.price ?? "$0"}</span>
                  <span className="ss-plan-period">{freeItem?.period}</span>
                </p>
                <p className="plan-terms">Read on this device</p>
                <p>{inline(freeItem?.body ?? "", "plan-free")}</p>
                <a className="acr-btn" href="/">Start free</a>
              </article>
              <article className="ss-plan">
                {/* QA taste-eyebrow: the "Recommended" label above $12 was deleted; "our most popular plan" stays in the card's supporting sentence (pricing.json). */}
                <h3>Plus</h3>
                <p className="plan-terms">10 AI deep reviews a month</p>
                <p>{inline(plusMonthly?.body ?? "", "plan-plus")}</p>
                <p>Cancel in the billing portal before renewal. Access continues through the paid period. Cancellation doesn’t automatically refund a charge. <a href="/refund/">Refund policy</a></p>
                <PlanSizePicker
                  name="plus-size"
                  sizes={plusSizes}
                  labels={{ plus: "Get Plus — $1 first month", "plus-annual": "Get Plus yearly" }}
                />
              </article>
              <article className="ss-plan">
                <h3>Single Review</h3>
                <p className="plan-terms">One review. No renewal.</p>
                <p>{inline(singleItem?.body ?? "", "plan-single")}</p>
                <PlanSizePicker
                  name="single-size"
                  sizes={singleSizes}
                  labels={{ "single-review": "Buy Single Review" }}
                />
              </article>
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
