// /pricing/ — the pricing page: the entry offer up front, the plans side by side, what each plan
// includes, the credit pack, the billing questions and the close back to the reader. The plans are
// the kit's PlanCard so their geometry and the billing switch come from the kit; the look (fill,
// tone, type) is the site's stylesheet, and every price is read from the pricing contract.

import type { ReactNode } from "react";

import type { NativeRouteProps } from "./registry";
import { Closing, Faq, HeroTool, PlanCard, Plans, Section } from "@/components/Layout";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import { CheckoutLink } from "@/components/CheckoutLink";
import { renderCopy } from "@/lib/copy";
import { entryOffer, getTier } from "@/lib/pricing-contract";

type PricingItem = {
  id: string;
  name: string;
  price: number;
  period: string;
  sub?: string;
  terms?: string;
  features?: readonly { title: string; body?: string }[];
  action?: { label: string; primary?: boolean; product?: string };
};

/** The kit's PlanCard takes a ReactNode; a string is prose, so it is rendered, not passed raw. */
const label = (value: ReactNode): ReactNode => (typeof value === "string" ? renderCopy(value) : value);

/** One plan's features as the plan copy states them. */
const features = (list: readonly { title: string; body?: string }[]) =>
  list.map((f) => (f.body ? `${f.title} — ${f.body}` : f.title));

/** The comparison table: label column left, the plan columns as the copy states them. */
const PlanTable = ({
  caption,
  columns,
  rows,
}: {
  caption?: string;
  columns: readonly string[];
  rows: readonly { label: string; values: readonly string[] }[];
}) => (
  <table className="ss-table">
    <caption>{caption ?? "Plan limits at a glance"}</caption>
    <thead>
      <tr>
        <th scope="col">{columns[0]}</th>
        {columns.slice(1).map((c) => (
          <th scope="col" key={c}>
            {c}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {rows.map((row) => (
        <tr key={row.label}>
          <th scope="row">{row.label}</th>
          {row.values.map((v, i) => (
            <td key={`${row.label}-${i}`}>{v}</td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
);

export default function PricingPage({ content, config }: NativeRouteProps) {
  const section = (key: string) => {
    const entry = content.sections[key];
    return entry && "title" in entry ? entry : undefined;
  };
  const plansSection = section("plans") as
    | { title?: string; body?: string; items?: readonly PricingItem[] }
    | undefined;
  const comparison = section("comparison") as
    | {
        title?: string;
        body?: string;
        table?: { caption?: string; columns: readonly string[]; rows: readonly { label?: string; cells: readonly string[]; values?: readonly string[]; status?: string }[] };
      }
    | undefined;
  const faq = section("faq") as { title?: string; items?: readonly { title: string; body: string }[] } | undefined;
  const closing = section("checkout") as { title?: string; body?: string; action?: { label: string; href?: string } } | undefined;
  const entry = entryOffer();

  const items = plansSection?.items ?? [];
  const packs = (items.filter((i) => i.id === "pack-5") as PricingItem[]);
  const subscriptions = items.filter((i) => i.id !== "pack-5");

  const table = comparison?.table;
  const tableRows = (table?.rows ?? []).map((r) => {
    const cells = "cells" in r && r.cells ? r.cells : "values" in r && r.values ? r.values : [];
    return { label: "label" in r && r.label ? r.label : cells[0] ?? "", values: ("label" in r && r.label ? cells : cells.slice(1)) };
  });

  return (
    <div className="acr-page">
      <SiteHeader config={config} route="/pricing/" />
      <main id="main-content" className="acr-main">
        <HeroTool id="top" title={content.h1} intro={content.heroText} lead={content.description}>
          <span className="acr-hero__hint">Compare the plans below, or start reading a contract free.</span>
        </HeroTool>

        <Section id="plans" title={plansSection?.title ?? "The plans"} band>
          {plansSection?.body ? <p className="ss-lede">{renderCopy(plansSection.body)}</p> : null}
          <Plans periods={{ month: "Monthly", year: "Yearly" }} defaultPeriod="month">
            {subscriptions.map((item) => {
              const tier = getTier(item.id);
              const primary = item.action?.primary === true || item.id === "pro";
              return (
                <PlanCard
                  key={item.id}
                  name={label(item.name)}
                  price={`$${item.price}`}
                  period={label(item.period)}
                  terms={label(item.sub ?? item.terms ?? "")}
                  features={features(item.features ?? [])}
                  featured={primary}
                  action={
                    tier ? (
                      <CheckoutLink
                        tierId={item.id}
                        offerId={entry.id}
                        moment="page"
                        className={primary ? "ss-btn ss-btn--primary" : "ss-btn"}
                      >
                        {item.action?.label ?? `Get ${item.name}`}
                      </CheckoutLink>
                    ) : undefined
                  }
                />
              );
            })}
          </Plans>
        </Section>

        <Section id="comparison" title={comparison?.title ?? "What separates the plans"}>
          {comparison?.body ? <p className="ss-lede">{renderCopy(comparison.body)}</p> : null}
          {table ? (
            <div className="ss-scroll">
              <PlanTable caption={table.caption} columns={table.columns} rows={tableRows} />
            </div>
          ) : null}
        </Section>

        {packs.length ? (
          <Section id="packs" title="One-time credit pack" band>
            <Plans>
              {packs.map((item) => (
                <PlanCard
                  key={item.id}
                  name={label(item.name)}
                  price={`$${item.price}`}
                  period={label(item.period)}
                  terms={label(item.sub ?? item.terms ?? "")}
                  features={features(item.features ?? [])}
                  action={
                    <CheckoutLink tierId={item.id} moment="page" className="ss-btn">
                      {item.action?.label ?? "Buy the pack"}
                    </CheckoutLink>
                  }
                />
              ))}
            </Plans>
          </Section>
        ) : null}

        <Section id="faq" title={faq?.title ?? "Billing questions"}>
          <Faq items={(faq?.items ?? []).map((item) => ({ question: renderCopy(item.title), answer: renderCopy(item.body) }))} />
        </Section>

        {closing ? (
          <Closing
            id="checkout"
            title={closing.title ?? ""}
            line={closing.body ? renderCopy(closing.body) : undefined}
            action={
              closing.action?.href ? (
                <a href={closing.action.href} className="ss-btn ss-btn--primary">
                  {closing.action.label}
                </a>
              ) : undefined
            }
          />
        ) : null}
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
