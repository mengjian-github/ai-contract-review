import type { ComponentType } from "react";

import { Section, Closing, Faq } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { renderCopy } from "@/lib/copy";
import type { NativeRouteProps } from "@/components/native/registry";

import privacyCopy from "@/content/privacy.json";
import termsCopy from "@/content/terms.json";
import cookiesCopy from "@/content/cookies.json";
import refundCopy from "@/content/refund.json";

type Item = { title?: string; body?: string };
type SectionCopy = {
  id?: string;
  title?: string;
  body?: string;
  items?: Item[];
  table?: {
    caption?: string;
    lastCheckedAt?: string;
    columns?: string[];
    rows?: Array<{ label?: string; cells?: string[] }>;
  };
};
type FaqItem = { question?: string; answer?: string };
type Cta = { label?: string; href?: string; primary?: boolean };
export type LegalCopy = {
  title?: string;
  description?: string;
  h1?: string;
  heroText?: string;
  ctas?: Cta[];
  sections?: SectionCopy[];
  faq?: FaqItem[];
  schema?: Record<string, unknown>;
};

/**
 * The legal pages (privacy, terms, cookies, refund): the hero is the policy's own h1 and opening
 * sentence, then each section of the approved copy in order, then the FAQ, then the closing action
 * back to the reader. Every section, table and question comes from content/<page>.json; nothing here
 * is invented by this file.
 */
/** Resolve a route to its approved legal copy. */
const pathOf = (route: NativeRouteProps["route"]): string =>
  typeof route === "string" ? route : route?.path ?? "/";

const copyForRoute = (route: NativeRouteProps["route"]): LegalCopy =>
  COPIES[pathOf(route).split("/").filter(Boolean).at(-1) ?? ""] ?? privacyCopy;

const isRoute = (route: NativeRouteProps["route"], key: string): boolean =>
  pathOf(route).split("/").filter(Boolean).at(-1) === key;

export default function LegalPage({ route, config }: NativeRouteProps) {
  const copy = copyForRoute(route);
  const sections = Array.isArray(copy.sections) ? copy.sections : [];
  const faq = Array.isArray(copy.faq) ? copy.faq : [];
  const cta = (copy.ctas ?? []).find((c) => c.primary) ?? copy.ctas?.[0];

  return (
    <div className="acr-page">
      <SiteHeader config={config} route={pathOf(route)} />
      <main id="main-content">
      <section className="ss-hero ss-hero--plain ss-lines">
        <div className="ss-hero-head">
          <h1>{copy.h1 ?? copy.title ?? "Privacy policy"}</h1>
        </div>
        <div className="ss-hero-intro">{renderCopy(copy.heroText ?? "")}</div>
      </section>

      {sections.map((section, index) => {
        const table = section.table;
        const columns = table?.columns ?? [];
        const rows = table?.rows ?? [];
        return (
          <Section
            key={section.id ?? index}
            id={section.id}
            title={section.title}
            band={index % 2 === 1}
          >
            {section.body ? renderCopy(section.body) : null}
            {table && columns.length > 0 && rows.length > 0 ? (
              <>
                {table.lastCheckedAt ? (
                  <p className="ss-note">
                    Last checked <time dateTime={table.lastCheckedAt}>{table.lastCheckedAt}</time>.
                  </p>
                ) : null}
                <div className="ss-scroll">
                  <table className="ss-table">
                    <caption>{table.caption ?? section.title}</caption>
                    <thead>
                      <tr>
                        {columns.map((column) => (
                          <th key={column} scope="col">
                            {column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, rowIndex) => (
                        <tr key={`${row.label ?? rowIndex}`}>
                          <th scope="row">{row.label ?? (row.cells ?? [])[0]}</th>
                          {(row.cells ?? []).slice(1).map((cell, cellIndex) => (
                            <td key={`${cellIndex}`}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}
            {Array.isArray(section.items) && section.items.length > 0 ? (
              <ul className="ss-points">
                {section.items.map((item, itemIndex) => (
                  <li key={itemIndex}>
                    {/* One content wrapper: the kit's li is a two-column grid (marker, text),
                        so a separate title and body element would each get their own track. */}
                    <div>
                      <strong>{item.title}</strong> {renderCopy(item.body ?? "")}
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
          </Section>
        );
      })}

      {faq.length > 0 ? (
        <Section id="faq" title="Questions this page answers" band>
          <Faq
            items={faq.map((item) => ({
              question: item.question ?? "",
              answer: item.answer ?? "",
            }))}
          />
        </Section>
      ) : null}

      {cta?.label && cta.href ? (
        <Closing
          id="closing"
          title={cta.label}
          line="The reader runs on your own device, with no account and no upload."
          action={
            <a className="ss-btn ss-btn--primary" href={cta.href}>
              {cta.label}
            </a>
          }
        />
      ) : (
        <Closing
          id="closing"
          title={isRoute(route, "cookies") ? "Read a contract here" : "Read a contract in the free reader"}
          line="The reader runs on your own device, with no account and no upload."
          action={
            <a className="ss-btn ss-btn--primary" href="/">
              Open the free reader
            </a>
          }
        />
      )}
      </main>
      <SiteFooter config={config} />
    </div>
  );
}

const COPIES: Record<string, LegalCopy> = {
  privacy: privacyCopy,
  terms: termsCopy,
  cookies: cookiesCopy,
  refund: refundCopy,
};
