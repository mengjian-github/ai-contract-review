"use client";

import { useEffect } from "react";
import siteConfig from "../lib/site-config.json";

type AnalyticsConfig = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
  cloudflare?: string;
  plausible?: {
    src?: string;
    domain?: string;
  };
};

type ClarityQueue = ((...args: unknown[]) => void) & { q?: unknown[] };

type AnalyticsWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  clarity?: ClarityQueue;
  __shipsiteAnalyticsLoaded?: boolean;
};

function configured(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function appendScript(src: string, load: "async" | "defer", attributes?: Record<string, string>) {
  const script = document.createElement("script");
  script.src = src;
  script[load] = true;
  for (const [name, value] of Object.entries(attributes ?? {})) {
    script.setAttribute(name, value);
  }
  document.head.appendChild(script);
}

export function AnalyticsTags() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;

    const tags = siteConfig.analyticsTags as AnalyticsConfig | undefined;
    if (!tags) return;

    const analyticsWindow = window as AnalyticsWindow;
    if (analyticsWindow.__shipsiteAnalyticsLoaded) return;

    let cancelled = false;
    let idleHandle: number | undefined;
    let timeoutHandle: number | undefined;

    const load = () => {
      if (cancelled || analyticsWindow.__shipsiteAnalyticsLoaded) return;
      analyticsWindow.__shipsiteAnalyticsLoaded = true;

      if (configured(tags.ga4)) {
        analyticsWindow.dataLayer = analyticsWindow.dataLayer || [];
        analyticsWindow.gtag = function () {
          analyticsWindow.dataLayer!.push(arguments);
        };
        analyticsWindow.gtag("js", new Date());
        analyticsWindow.gtag("config", tags.ga4);
        appendScript(
          `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tags.ga4)}`,
          "async",
        );
      }

      if (configured(tags.clarity)) {
        analyticsWindow.clarity = analyticsWindow.clarity || function () {
          const clarity = analyticsWindow.clarity;
          if (clarity) {
            clarity.q = clarity.q || [];
            clarity.q.push(arguments);
          }
        };
        appendScript(`https://www.clarity.ms/tag/${encodeURIComponent(tags.clarity)}`, "async");
      }

      if (configured(tags.gtm)) {
        analyticsWindow.dataLayer = analyticsWindow.dataLayer || [];
        analyticsWindow.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
        appendScript(
          `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(tags.gtm)}`,
          "async",
        );
      }

      if (configured(tags.cloudflare)) {
        appendScript("https://static.cloudflareinsights.com/beacon.min.js", "defer", {
          "data-cf-beacon": JSON.stringify({ token: tags.cloudflare }),
        });
      }

      if (configured(tags.plausible?.src) && configured(tags.plausible.domain)) {
        appendScript(tags.plausible.src, "defer", {
          "data-domain": tags.plausible.domain,
        });
      }
    };

    // Analytics and replay tags are not needed for first paint. Wait for an
    // idle slot after hydration (bounded so busy pages still load them) instead
    // of fetching them while hero content and stylesheets are still arriving.
    if (typeof window.requestIdleCallback === "function") {
      idleHandle = window.requestIdleCallback(load, { timeout: 1200 });
    } else {
      timeoutHandle = window.setTimeout(load, 60);
    }

    return () => {
      cancelled = true;
      if (idleHandle !== undefined && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleHandle);
      }
      if (timeoutHandle !== undefined) window.clearTimeout(timeoutHandle);
    };
  }, []);

  return null;
}
