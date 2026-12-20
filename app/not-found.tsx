// The site's own 404 (the platform writes no chrome on it): the brand header
// and footer the rest of the site wears, a plain statement of what went wrong,
// and one link home — nothing else.
//
// It renders its own <html> because a not-found can render outside the root
// layout; it links the site's own stylesheet so the chrome, the buttons and
// the footer are the site's look.

import "./globals.css";
import "./404.css";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import siteConfigJson from "@/lib/site-config.json";
import type { SiteConfig } from "@/lib/site-config";

const siteConfig = siteConfigJson as unknown as SiteConfig;

const COPY = {
  title: "Page not found",
  heading: "This page is not here",
  body: "The address may have changed, or the link that brought you here may be out of date.",
  home: "Back to the contract reader",
};

export const metadata = {
  title: `${COPY.title} — ${siteConfig.brandName}`,
  description: COPY.body,
};

export default function NotFound() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <title>{`${COPY.title} — ${siteConfig.brandName}`}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, follow" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      </head>
      <body className="acr-page acr-notfound">
        <SiteHeader config={siteConfig} />
        <main id="main" className="ss-hero ss-hero--plain ss-lines acr-notfound__main">
          <div className="ss-hero-head">
            <h1>{COPY.heading}</h1>
          </div>
          <div className="ss-hero-intro nf-actions">
            <p>{COPY.body}</p>
            <p>
              <a className="ss-primary nf-primary" href="/">
                {COPY.home}
              </a>
            </p>
          </div>
        </main>
        <SiteFooter config={siteConfig} />
      </body>
    </html>
  );
}
