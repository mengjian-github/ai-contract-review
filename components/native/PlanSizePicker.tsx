"use client";

// One column's sizes as a vertical, selectable list. Each row carries the
// ai_deep_reviews count, its price and the price per ai_deep_review, and the
// column keeps a single buy button that follows the selected row.
import { useState, type ReactNode } from "react";

export type PlanSize = {
  product: string;
  reviews: string;
  reviewCount: number;
  price: ReactNode;
  priceUsd: number;
  perReview: string;
  perReviewUsd: number;
  note?: string;
};

export default function PlanSizePicker({
  name,
  sizes,
  labels,
  initial,
}: {
  name: string;
  sizes: PlanSize[];
  labels: Record<string, string>;
  initial?: string;
}) {
  const [selected, setSelected] = useState(initial ?? sizes[0]?.product ?? "");
  const current = sizes.find((s) => s.product === selected) ?? sizes[0];
  if (!current) return null;
  return (
    <div className="acr-plan-picker">
      <div className="acr-plan-sizes" role="radiogroup" aria-label="Choose a size">
        {sizes.map((s) => (
          <label
            key={s.product}
            className="acr-plan-size"
            data-shipsite-plan-option
            data-product={s.product}
            data-selected={s.product === current.product ? "true" : undefined}
            data-reviews={s.reviewCount}
            data-price-usd={s.priceUsd}
            data-price-per-review-usd={s.perReviewUsd}
          >
            <input
              type="radio"
              name={name}
              value={s.product}
              checked={s.product === current.product}
              onChange={() => setSelected(s.product)}
            />
            <span className="acr-plan-size__body">
              <span className="acr-plan-size__reviews">{s.reviews}</span>
              <span className="acr-plan-size__price">{s.price}</span>
              <span className="acr-plan-size__unit">{s.perReview}</span>
              {s.note ? <span className="acr-plan-size__note">{s.note}</span> : null}
            </span>
          </label>
        ))}
      </div>
      <a
        className="acr-btn"
        href={`/api/pay/checkout?plan=${current.product}`}
        data-shipsite-checkout
        data-product={current.product}
        data-shipsite-cta
        data-shipsite-moment="page"
      >
        {labels[current.product] ?? "Buy"}
      </a>
    </div>
  );
}