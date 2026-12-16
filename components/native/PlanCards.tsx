"use client";

import { useEffect, useState } from "react";
import inline from "./inline";

type PlanItem = { title: string; body: string };

type Tier = {
  id: string;
  name: string;
  monthly: { label: string; per: string; body: string };
  yearly: { label: string; per: string; billed: string; save: string; body: string };
  checkout?: boolean;
  recommended?: boolean;
};

// Prices are the checkout contract's own numbers; the page never states another price.
const TIERS: Tier[] = [
  {
    id: "free",
    name: "Free",
    monthly: {
      label: "$0",
      per: "forever",
      body: "The whole device tool: parse a text-based PDF, DOCX, TXT or pasted text, extract amounts, dates and renewal and termination clauses, compare versions, export a report. No sign-in.",
    },
    yearly: {
      label: "$0",
      per: "forever",
      billed: "",
      save: "",
      body: "The device tool is free either way — there is no paid version of it.",
    },
  },
  {
    id: "pro",
    name: "Pro",
    monthly: {
      label: "$15",
      per: "/month",
      body: "20 cloud deep reads a month, for recurring contracts where you want the semantic layer a device cannot provide.",
    },
    yearly: {
      label: "$12.50",
      per: "/month",
      billed: "Billed $150 a year",
      save: "Two months free — save $30 a year",
      body: "The same 20 cloud deep reads a month, on yearly billing.",
    },
    checkout: true,
    recommended: true,
  },
  {
    id: "studio",
    name: "Studio",
    monthly: {
      label: "$39",
      per: "/month",
      body: "100 cloud deep reads a month, for heavy review cycles across many documents and counterparties.",
    },
    yearly: {
      label: "$32.50",
      per: "/month",
      billed: "Billed $390 a year",
      save: "Two months free — save $78 a year",
      body: "The same 100 cloud deep reads a month, on yearly billing.",
    },
    checkout: true,
  },
];

export default function PlanCards({ body }: { body?: string }) {
  const [billing, setBilling] = useState<"monthly" | "yearly">("monthly");
  // Real completed reviews in the last 7 days, from the site's own counter.
  // Rendered only when it is above zero — never a fabricated or zero proof.
  const [reviews, setReviews] = useState<number | null>(null);
  const [portalNote, setPortalNote] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/_site/stats", { headers: { accept: "application/json" }, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => { if (live && b && typeof b.reviewsLast7Days === "number") setReviews(b.reviewsLast7Days); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);

  // Subscribers manage or cancel the plan in Stripe's billing portal, opened
  // by this control; a signed-out visitor is sent to sign in first.
  const openPortal = async (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    try {
      const response = await fetch("/api/pay/portal", { method: "GET", credentials: "same-origin", headers: { accept: "application/json" } });
      const body = await response.json().catch(() => null);
      if (response.ok && body?.url) { window.location.assign(body.url); return; }
      if (response.status === 401) {
        window.location.assign(`/api/auth/google/start?returnTo=${encodeURIComponent("/pricing/")}`);
        return;
      }
      setPortalNote(body?.error === "no_subscription" ? "No active subscription on this account yet." : "The billing portal is not available right now. Please try again later.");
    } catch {
      setPortalNote("The billing portal is not available right now. Please try again later.");
    }
  };

  return (
    <div className="acr-planswrap">
      <div
        className="acr-billing"
        role="group"
        aria-label="Billing period"
        data-billing={billing}
      >
        <button
          type="button"
          className={`acr-billing__btn${billing === "monthly" ? " acr-billing__btn--on" : ""}`}
          aria-pressed={billing === "monthly"}
          onClick={() => setBilling("monthly")}
        >
          Monthly
        </button>
        <button
          type="button"
          className={`acr-billing__btn${billing === "yearly" ? " acr-billing__btn--on" : ""}`}
          aria-pressed={billing === "yearly"}
          onClick={() => setBilling("yearly")}
        >
          Yearly — two months free
        </button>
      </div>

      <div className="acr-plans">
        {TIERS.map((tier) => (
          <article
            key={tier.id}
            className={`acr-plan${tier.recommended ? " acr-plan--featured" : ""}`}
            data-plan={tier.id}
          >
            <h3 className="acr-plan__name">
              {tier.name}
              {tier.recommended ? <span className="acr-plan__badge">Recommended</span> : null}
            </h3>
            <p className="acr-plan__price acr-plan__price--monthly">
              <span className="acr-plan__figure">{tier.monthly.label}</span>
              <span className="acr-plan__period">{tier.monthly.per}</span>
            </p>
            <p className="acr-plan__price acr-plan__price--yearly">
              <span className="acr-plan__figure">{tier.yearly.label}</span>
              <span className="acr-plan__period">{tier.yearly.per}</span>
              {tier.yearly.billed ? (
                <span className="acr-plan__billed">{tier.yearly.billed}</span>
              ) : null}
            </p>
            {billing === "yearly" && tier.yearly.save ? (
              <p className="acr-plan__save">{tier.yearly.save}</p>
            ) : null}
            <p className="acr-plan__body">
              {billing === "monthly" ? tier.monthly.body : tier.yearly.body}
            </p>
            {tier.id === "free" ? (
              <a className="acr-btn acr-btn--ghost" href="/">
                Use the free tool
              </a>
            ) : tier.checkout ? (
              <>
                <a
                  className="acr-btn"
                  href={`/api/pay/checkout?plan=${tier.id}`}
                  data-shipsite-checkout
                  data-product={tier.id}
                  data-shipsite-cta
                  data-shipsite-moment="page"
                  data-shipsite-offer={tier.id}
                >
                  Start {tier.name} — {tier.monthly.label}
                  {tier.monthly.per}
                </a>
                <a
                  className="acr-btn acr-btn--yearly"
                  href={`/api/pay/checkout?plan=${tier.id}-annual`}
                  data-shipsite-checkout
                  data-product={`${tier.id}-annual`}
                  data-shipsite-cta
                  data-shipsite-moment="page"
                  data-shipsite-offer={`${tier.id}-annual`}
                >
                  Start {tier.name} yearly
                </a>
                <p className="acr-plan__terms">Secure checkout through Stripe. Cancel or manage your plan anytime in the billing portal, and get a full refund within 14 days — see the <a href="/refund/">refund policy</a>.</p>
              </>
            ) : null}
          </article>
        ))}
      </div>
      <div className="acr-manage">
        <p className="acr-manage__line">
          Already on Pro or Studio?{" "}
          <button type="button" className="acr-manage__btn" data-shipsite-billing-portal onClick={openPortal}>
            Manage subscription
          </button>
        </p>
        {portalNote ? <p className="acr-manage__note">{portalNote}</p> : null}
        {reviews !== null && reviews > 0 ? (
          <p className="acr-trustline">{reviews.toLocaleString("en-US")} contract reviews completed here in the last 7 days.</p>
        ) : null}
      </div>
      {body ? <p className="acr-smallprint">{inline(body, "plans")}</p> : null}
    </div>
  );
}
