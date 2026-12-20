import type { ReactNode } from "react";

/** The funnel tags every paid call to action carries: the checkout link itself is the press. */
export function CheckoutLink({
  tierId,
  label,
  offerId,
  moment = "page",
  className,
  children,
}: {
  /** The tier id the checkout charges (data-product). */
  tierId: string;
  /** The words on the button: today's price from the pricing contract. */
  label?: ReactNode;
  /** The offer id for the funnel (data-shipsite-offer). */
  offerId?: string;
  /** The funnel moment this control sits in. */
  moment?: string;
  className?: string;
  children?: ReactNode;
}) {
  const href = `/api/pay/checkout?plan=${encodeURIComponent(tierId)}${offerId ? `&offer=${encodeURIComponent(offerId)}` : ""}`;
  return (
    <a
      className={className ?? "ss-plan-cta"}
      href={href}
      data-shipsite-checkout=""
      data-product={tierId}
      data-shipsite-cta=""
      data-shipsite-moment={moment}
      data-shipsite-offer={offerId ?? tierId}
    >
      {children ?? label ?? `Get ${tierId}`}
    </a>
  );
}
