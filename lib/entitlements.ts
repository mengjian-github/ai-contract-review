/**
 * Tier entitlements for the contract reader — the allowances the pricing
 * contract states, used by the paywall cards (LimitCard, OfferCard, wait
 * compare) so a limit shown to a visitor is always the contract's number.
 * Keep in step with content/pricing.json: the copy is the source of truth.
 */

export type TierLimits = {
  id: string;
  /** Cloud AI checks the tier includes. */
  cloudChecks: number | null;
  /** Local contract reads per month. */
  localReads: number | null;
  /** Longest contract the tier accepts, in pages. */
  maxPages: number | null;
  /** Formats the tier can export. */
  exports: string[];
  /** Two-version comparison allowed. */
  comparison: boolean;
};

export const FREE_LIMITS: TierLimits = {
  id: "free",
  cloudChecks: 0,
  localReads: 30,
  maxPages: 30,
  exports: ["TXT"],
  comparison: false,
};

export const TIER_LIMITS: Record<string, TierLimits> = {
  free: FREE_LIMITS,
  pro: {
    id: "pro",
    cloudChecks: 20,
    localReads: 60,
    maxPages: 100,
    exports: ["PDF", "DOCX"],
    comparison: true,
  },
  "pro-annual": {
    id: "pro-annual",
    cloudChecks: 20,
    localReads: 60,
    maxPages: 100,
    exports: ["PDF", "DOCX"],
    comparison: true,
  },
  studio: {
    id: "studio",
    cloudChecks: 60,
    localReads: 200,
    maxPages: 150,
    exports: ["PDF", "DOCX"],
    comparison: true,
  },
  "studio-annual": {
    id: "studio-annual",
    cloudChecks: 60,
    localReads: 200,
    maxPages: 150,
    exports: ["PDF", "DOCX"],
    comparison: true,
  },
  "pack-5": {
    id: "pack-5",
    cloudChecks: 5,
    localReads: null,
    maxPages: 100,
    exports: ["PDF", "DOCX"],
    comparison: true,
  },
};

export function tierLimits(tierId: string | null | undefined): TierLimits {
  return TIER_LIMITS[tierId ?? "free"] ?? FREE_LIMITS;
}
