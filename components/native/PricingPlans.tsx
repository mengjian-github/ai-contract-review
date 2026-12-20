"use client";

import { useState } from "react";
import { PlanCard } from "@/components/Layout";
import { CheckoutLink } from "@/components/CheckoutLink";

/** One plan as the pricing page shows it; every price comes from the pricing contract. */
export type PlanView = {
  /** The tier id the checkout charges. */
  tierId: string;
  name: string;
  price: string;
  period: string;
  terms?: string;
  features: string[];
  /** Which billing set the card belongs to; the pack and the free plan sit in both. */
  billing: "always" | "month" | "year";
  featured?: boolean;
  ctaLabel: string;
  /** A plain link for a plan that is not bought; paid plans use the checkout link. */
  href?: string;
  offerId?: string;
};

/**
 * The plans, side by side, with the monthly and the yearly set of the two subscriptions.
 * Both sets are in the page's HTML; the toggle shows one at a time.
 */
export default function PricingPlans({
  plans,
  monthLabel,
  yearLabel,
  yearNote,
}: {
  plans: PlanView[];
  monthLabel: string;
  yearLabel: string;
  yearNote: string;
}) {
  const [period, setPeriod] = useState<"month" | "year">("month");
  const action = (plan: PlanView) =>
    plan.href ? (
      <a className="ss-plan-cta" href={plan.href}>
        {plan.ctaLabel}
      </a>
    ) : plan.tierId === "free" ? (
      <a className="ss-plan-cta" href="/">
        {plan.ctaLabel}
      </a>
    ) : (
      <CheckoutLink tierId={plan.tierId} offerId={plan.offerId} label={plan.ctaLabel} />
    );
  return (
    <div className="acr-plans">
      <div className="acr-plans__periods" role="group" aria-label={`${monthLabel} / ${yearLabel}`}>
        <button type="button" aria-pressed={period === "month"} onClick={() => setPeriod("month")}>
          {monthLabel}
        </button>
        <button type="button" aria-pressed={period === "year"} onClick={() => setPeriod("year")}>
          {yearLabel} <span className="acr-plans__save">{yearNote}</span>
        </button>
      </div>
      <div className="acr-plans__grid">
        {plans.map((plan) => (
          <div key={plan.tierId} className="acr-plans__cell" hidden={plan.billing !== "always" && plan.billing !== period}>
            <PlanCard
              name={plan.name}
              price={plan.price}
              period={plan.period}
              terms={plan.terms}
              features={plan.features}
              featured={plan.featured}
              billing={plan.billing === "year" ? "year" : "month"}
              action={action(plan)}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
