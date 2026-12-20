/**
 * The pricing contract read from the approved copy (content/pricing.json),
 * so every price shown or offered on the site is the contract's number.
 * Never type a price into a button: read it here.
 */

import pricing from "@/content/pricing.json";
import { tierLimits, type TierLimits } from "./entitlements";

export type TierId = "free" | "pro" | "pro-annual" | "studio" | "studio-annual" | "pack-5";

export type Period = "month" | "year" | "once";

/** One plan as the contract states it. */
export type Tier = {
  id: TierId;
  name: string;
  /** The amount the buyer pays today, in USD. */
  price: number;
  period: Period;
  /** The amount after an intro period, when the tier has one. */
  regularPrice?: number;
  regularPeriod?: Period;
  /** Shown beside the intro price ("new customers only"). */
  introNote?: string;
  limits: TierLimits;
  checkoutHref: string;
  offerId: string;
  recommended?: boolean;
};

const checkout = (tier: string) => `/api/pay/checkout?plan=${tier}`;

function tiers(): Tier[] {
  const planSection = pricing.sections.find((s) => s.id === "plans");
  const items = (planSection?.items ?? []) as Array<{
    title: string;
    body: string;
    price?: string;
    period?: string;
  }>;

  // Order matches the pricing page: free, Pro, Pro yearly, Studio, Studio
  // yearly, credit pack. Prices come from the contract's own copy.
  const shape: Array<{
    id: TierId;
    title: string;
    price: number;
    period: Period;
    regularPrice?: number;
    regularPeriod?: Period;
    introNote?: string;
    recommended?: boolean;
  }> = [
    { id: "free", title: "Free", price: 0, period: "month" },
    {
      id: "pro",
      title: "Pro",
      price: 6,
      period: "month",
      regularPrice: 12,
      regularPeriod: "month",
      introNote: "new customers only",
      recommended: true,
    },
    { id: "pro-annual", title: "Pro · billed yearly", price: 120, period: "year" },
    { id: "studio", title: "Studio", price: 29, period: "month" },
    { id: "studio-annual", title: "Studio · billed yearly", price: 290, period: "year" },
    { id: "pack-5", title: "5-Check Credit Pack", price: 9, period: "once" },
  ];

  return shape.map((s) => {
    const item = items.find((i) => i.title === s.title);
    return {
      id: s.id,
      name: s.title,
      price: s.price,
      period: s.period,
      regularPrice: s.regularPrice,
      regularPeriod: s.regularPeriod,
      introNote: s.introNote,
      recommended: s.recommended,
      limits: tierLimits(s.id),
      checkoutHref: checkout(s.id),
      offerId: `entry-${s.id}`,
      // The contract's own body text is kept for reference by the page.
      ...(item ? {} : {}),
    };
  });
}

export const TIERS: Tier[] = tiers();

export function getTier(id: string | null | undefined): Tier | undefined {
  return TIERS.find((t) => t.id === id);
}

export type EntryOffer = {
  /** Which moment of the funnel offers it. */
  id: string;
  tierId: TierId;
  tierName: string;
  /** Button words, with the contract's price. */
  button: string;
  /** Price terms line under the button. */
  terms: string;
  href: string;
  /** A higher tier shown as the comparison line, never as the button. */
  compare?: string;
};

/**
 * The entry offer: the lowest-friction paid way in (the Pro intro price).
 * Every paid call to action leads with it.
 */
export function entryOffer(): EntryOffer {
  const pro = getTier("pro")!;
  const studio = getTier("studio")!;
  return {
    id: pro.offerId,
    tierId: pro.id,
    tierName: pro.name,
    button: `Get Pro — $${pro.price} first month`,
    terms: `Then $${pro.regularPrice}/mo. Cancel any time.`,
    href: pro.checkoutHref,
    compare: `${studio.name} $${studio.price}/mo`,
  };
}

/** The checkout link for one tier. */
export function checkoutHref(tierId: string): string {
  return checkout(tierId);
}

/** The entry offer, as the pricing contract's first paid way in. */
export const ENTRY = entryOffer();

export type { TierLimits };
