import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "@/components/native/registry";
import ContactForm from "./ContactForm";
import inline from "./inline";

function section(content: NativeRouteProps["content"], id: string) {
  return content.sections.find((s) => s.id === id);
}

export default function ContactPage({ route, content, config }: NativeRouteProps) {
  const what = section(content, "what-to-write");
  const limits = section(content, "limits");

  return (
    <div className="acr-page">
      <SiteHeader config={config} route={route.path} />
      <main id="main-content">
        <section className="acr-row acr-row--tight">
          <div className="acr-shell acr-inner">
            <h1 className="acr-h1">{content.h1}</h1>
            <p className="acr-lede">{inline(content.heroText, "lede")}</p>
          </div>
        </section>

        <section className="acr-row">
          <div className="acr-shell acr-contact">
            <div className="acr-contact__form">
              <h2 className="acr-h2">Write to us</h2>
              <ContactForm />
            </div>
            <div className="acr-contact__aside">
              <div className="acr-prose">
                <h2>{what?.title}</h2>
                <p>{inline(what?.body ?? "", "wtw")}</p>
              </div>
              <div className="acr-prose">
                <h2>{limits?.title}</h2>
                <p>{inline(limits?.body ?? "", "lim")}</p>
              </div>
            </div>
          </div>
        </section>

        <section className="acr-row acr-row--accent">
          <div className="acr-shell acr-inner acr-closing">
            <p>Not sure what a clause in your contract means? The free reader shows you, right in your browser.</p>
            <a className="acr-btn" href="/">
              Review my contract free
            </a>
          </div>
        </section>
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
