import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "@/components/native/registry";
import ContactForm from "./ContactForm";
import inline from "./inline";

function section(content: NativeRouteProps["content"], id: string) {
  return content.sections.find((s) => s.id === id);
}

export default function ContactPage({ route, content, config }: NativeRouteProps) {
  const writeAbout = section(content, "write-about");
  const notCovered = section(content, "not-covered");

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
              {writeAbout ? (
                <div className="acr-prose">
                  <h2>{writeAbout.title}</h2>
                  <p>{inline(writeAbout.body ?? "", "wa")}</p>
                  {writeAbout.items?.length ? (
                    <ul className="acr-points">
                      {writeAbout.items.map((it) => (
                        <li key={it.title ?? it.body}>
                          {it.title ? <strong>{it.title}</strong> : null}
                          {it.title && it.body ? " — " : null}
                          {it.body ? inline(it.body, `${writeAbout.id}-it`) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
              {notCovered ? (
                <div className="acr-prose">
                  <h2>{notCovered.title}</h2>
                  <p>{inline(notCovered.body ?? "", "nc")}</p>
                </div>
              ) : null}
            </div>
          </div>
        </section>

        <section className="acr-row acr-row--accent">
          <div className="acr-shell acr-inner acr-closing">
            <p>
              Not sure what a clause in your own contract means? The free reader extracts the key
              terms in your browser, before you write to anyone.
            </p>
            <a className="acr-tool-link" href="/">
              Review my contract free
            </a>
          </div>
        </section>
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
