import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import type { NativeRouteProps } from "@/components/native/registry";
import inline from "./inline";

/**
 * The legal pages share a reading layout, but each page is its own component
 * (one file per draft) with its own head section and closing line.
 */
export default function LegalPage({
  route,
  content,
  config,
  closing,
}: NativeRouteProps & { closing?: { text: string; href: string; label: string } }) {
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

        <div className="acr-shell acr-inner acr-legal">
          {content.sections.map((s, i) => (
            <section className="acr-legal__section" key={s.id} id={s.id}>
              <h2 className="acr-h2">{s.title}</h2>
              {s.body
                ? s.body.split("\n\n").map((para, j) => (
                    para.startsWith("> ") ? (
                      <blockquote className="acr-quote" key={j}>
                        <p>{inline(para.slice(2), `${s.id}-${j}`)}</p>
                      </blockquote>
                    ) : (
                      <p className="acr-prose__p" key={j}>
                        {inline(para, `${s.id}-${j}`)}
                      </p>
                    )
                  ))
                : null}
              {s.items?.length ? (
                <ul className="acr-points">
                  {s.items.map((it) => (
                    <li key={it.title ?? it.body}>
                      {it.title ? <strong>{it.title}</strong> : null}
                      {it.title && it.body ? " — " : null}
                      {it.body ? inline(it.body, `${s.id}-it`) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {i === 0 && closing ? null : null}
            </section>
          ))}
        </div>

        <section className="acr-row acr-row--accent">
          <div className="acr-shell acr-inner acr-closing">
            <p>{closing?.text ?? "Questions about this page? Write to us and we will answer."}{config.contactEmail && <> <a href={`mailto:${config.contactEmail}`}>{config.contactEmail}</a></>}</p>
            {closing ? (
              <a className="acr-btn" href={closing.href}>
                {closing.label}
              </a>
            ) : (
              <a className="acr-btn" href="/contact/">
                Contact us
              </a>
            )}
          </div>
        </section>
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
