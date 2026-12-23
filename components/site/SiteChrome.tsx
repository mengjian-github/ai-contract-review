"use client";
import { SiteEvents } from "../SiteEvents";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { SiteConfig } from "@/lib/site-config";
import { DEFAULT_UI_STRINGS } from "@/lib/ui-strings";
import { AccountArea } from "@/components/AccountArea";

function Mark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M7 3.5h12l6 6V28.5H7z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M19 3.5v6h6M11 15h10M11 20h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7 3.5h12l6 6H7z" fill="currentColor" opacity=".1" />
    </svg>
  );
}


export function SiteHeader({ config, route = "/", currentPath }: { config: SiteConfig; route?: string; currentPath?: string }) {
  const pathname = usePathname();
  const here = currentPath ?? pathname ?? route;
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [here]);
  const normalize = (p: string) => (p.length > 1 && p.endsWith("/") ? p.slice(0, -1) : p);
  const activeFor = (href: string) => {
    const hereN = normalize(here);
    const hrefN = normalize(href);
    return hrefN === "/" ? hereN === "/" || hereN === "/index" : hereN === hrefN || hereN.startsWith(`${hrefN}/`);
  };
  return (
    <header className="acr-header">
      <SiteEvents />
      <a className="ss-skip-link" href="#main-content">Skip to content</a>
      <div className="acr-shell acr-header__inner">
        <a className="acr-brand" href="/" aria-label="AI Contract Review home">
          {config.brandLogo ? (
            <img className="brand-logo" src={config.brandLogo} alt="" width={32} height={32} />
          ) : (
            <span className="acr-brand__mark"><Mark /></span>
          )}
          <span>{config.brandName}</span>
        </a>
        <nav className="acr-nav" aria-label={DEFAULT_UI_STRINGS.navLabel}>
          {config.nav.map((item) => {
            const active = activeFor(item.href);
            return <a key={item.href} href={item.href} aria-current={active ? "page" : undefined}>{item.label}</a>;
          })}
        </nav>
        <div className="ss-header-actions" data-shipsite-account>
          <AccountArea />
        </div>
        <button className="acr-menu-button" type="button" aria-expanded={open} aria-controls="site-menu" aria-label={open ? DEFAULT_UI_STRINGS.menuClose : DEFAULT_UI_STRINGS.menuOpen} onClick={() => setOpen((value) => !value)}>
          <span>{open ? "Close" : "Menu"}</span>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d={open ? "M4 4l12 12M16 4L4 16" : "M3 5h14M3 10h14M3 15h14"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      {open && (
        <div className="acr-mobile-menu" id="site-menu">
          <nav className="acr-shell" aria-label="Mobile navigation">
            {config.nav.map((item) => <a key={item.href} href={item.href} aria-current={activeFor(item.href) ? "page" : undefined}>{item.label}</a>)}
            <div className="ss-header-actions" data-shipsite-account>
              <AccountArea layout="list" />
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}

function linkContent(item: { title: string; body: string }): ReactNode {
  const match = item.body.match(/^(.*?)\[([^\]]+)\]\(([^)]+)\)(.*)$/);
  if (!match) return item.body;
  return <>{match[1]}<a href={match[3]}>{match[2]}</a>{match[4]}</>;
}

export function SiteFooter({ config }: { config: SiteConfig }) {
  return (
    <footer className="acr-footer">
      <div className="acr-shell acr-footer__top">
        <div className="acr-footer__brand">
          <a className="acr-brand" href="/"><span className="acr-brand__mark"><Mark size={36} /></span><span>{config.brandName}</span></a>
          <p>{config.footerNote}</p>
          <a className="acr-footer__start" href="/">Read a contract free</a>
        </div>
        <div className="acr-footer__groups">
          {(config.footerGroups ?? []).map((group) => (
            <div className="acr-footer__group" key={group.title}>
              <h2>{group.title}</h2>
              <ul>{(group.links ?? []).map((item) => <li key={item.label}><a href={item.href}>{item.label}</a></li>)}</ul>
            </div>
          ))}
        </div>
      </div>
      <div className="acr-shell acr-footer__legal">
        {config.contactEmail && <a href={`mailto:${config.contactEmail}`}>{config.contactEmail}</a>}
        <p>Plain-language software, independent of any law firm or third-party service.</p>
        <p>© {new Date().getFullYear()} AI Contract Review</p>
        <a href="https://shipsite.ai" rel="noopener noreferrer">Built with ShipSite</a>
      </div>
    </footer>
  );
}
