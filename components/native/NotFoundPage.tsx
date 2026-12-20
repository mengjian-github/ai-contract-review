import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import configJson from "@/lib/site-config.json";
import type { SiteConfig } from "@/lib/site-config";

const config = configJson as unknown as SiteConfig;

// The 404: the site's own chrome and a short way back to the reader.
// The platform's app/not-found.tsx wraps this component and sets the status code.
export function NotFoundPage() {
  return (
    <div className="acr-page acr-404">
      <SiteHeader config={config} />
      <main id="main-content" className="acr-shell acr-404__body">
        <p className="acr-404__code" aria-hidden="true">404</p>
        <h1>That page is not here</h1>
        <p className="acr-lede">
          The link may be out of date. The reader is where the work happens — you can start a
          contract there in a few seconds, or go back to the home page.
        </p>
        <p className="acr-404__actions">
          <a className="acr-tool-link" href="/">Read a contract free</a>
          <a className="acr-quiet-link" href="/pricing/">See the plans</a>
        </p>
      </main>
      <SiteFooter config={config} />
    </div>
  );
}

export default NotFoundPage;
