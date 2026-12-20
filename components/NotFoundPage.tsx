import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { siteConfig } from "@/lib/site-config";

const COPY = {
  eyebrow: "404",
  title: "This page is not on the site",
  body: "The address you opened has no page here. The reader still works: open it and drop a contract in.",
  home: "Open the free reader",
  pricing: "See paid plans",
};

/** The 404 page: no page at this address, and two real ways onward. */
export default function NotFoundPage() {
  return (
    <>
      <SiteHeader config={siteConfig} />
      <main id="main" className="nf-page">
        <p className="nf-code">{COPY.eyebrow}</p>
        <h1>{COPY.title}</h1>
        <p className="nf-body">{COPY.body}</p>
        <div className="nf-actions">
          <a className="ss-btn ss-btn--primary" href="/">
            {COPY.home}
          </a>
          <a className="ss-btn ss-btn--secondary" href="/pricing/">
            {COPY.pricing}
          </a>
        </div>
      </main>
      <SiteFooter config={siteConfig} />
    </>
  );
}
