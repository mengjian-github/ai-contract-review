import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "@/components/native/registry";
import ContactForm from "./ContactForm";
import { renderCopy, inline } from "@/lib/copy";

function section(content: NativeRouteProps["content"], id: string) {
  return content.sections.find((s) => s.id === id);
}

function Guidance({ group }: { group: NativeRouteProps["content"]["sections"][number] | undefined }) {
  if (!group) return null;
  return (
    <div className="acr-prose">
      <h2>{group.title}</h2>
      <p>{inline(group.body ?? "", group.id)}</p>
      {!!group.items?.length && <dl className="acr-guidance">
        {group.items.map((item, index) => (
          <div key={index}>
            <dt>{item.title}</dt>
            <dd>{inline(item.body ?? "", group.id + "-" + index)}</dd>
          </div>
        ))}
      </dl>}
    </div>
  );
}

export default function ContactPage({ route, content, config }: NativeRouteProps) {
  const what = section(content, "what-to-write");
  const limits = section(content, "what-we-cannot-help");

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
              {config.contactEmail && <p>Or email <a href={`mailto:${config.contactEmail}`}>{config.contactEmail}</a>.</p>}
            </div>
            <div id="what-to-write" className="acr-contact__aside"><Guidance group={what} /></div>
            <div id="limits" className="acr-contact__limits"><Guidance group={limits} /></div>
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
