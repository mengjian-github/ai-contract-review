"use client";

import { useEffect } from "react";

// Webfonts never hold first paint (patrol chg_ux_4de55f87599650cf: LCP 8s on
// a cold visit). PageRenderer ships each recipe font CSS as a non-blocking
// <link rel="preload" as="style" data-site-webfont> in the initial HTML; this
// component promotes each preload to a real stylesheet once it has arrived
// (the loadCSS rel-swap — the browser reuses the preload, no second fetch).
// The recipe's system stacks (Georgia/Arial) paint immediately and
// display=swap keeps text visible while the font files load. Offline the
// preload errors, is dropped, and the fallbacks stay.
export function Webfonts() {
  useEffect(() => {
    const links = Array.from(
      document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="style"][data-site-webfont]'),
    );
    for (const link of links) {
      const promote = () => {
        link.rel = "stylesheet";
      };
      // The preload may already have finished before hydration attached this
      // effect (warm cache): a completed resource-timing entry means the CSS
      // is in hand and can be promoted right away.
      const arrived = performance
        .getEntriesByName(link.href, "resource")
        .some((entry) => (entry as PerformanceResourceTiming).responseEnd > 0);
      if (arrived) {
        promote();
        continue;
      }
      link.addEventListener("load", promote, { once: true });
      link.addEventListener("error", () => link.remove(), { once: true });
    }
  }, []);
  return null;
}
