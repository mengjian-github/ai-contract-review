// The selling funnel's one delegate (normally written by the platform build from
// shared/selling-funnel.ts; that source is absent in this tree, so the site
// provides the same contract: data-shipsite-paywall -> paywall_shown once per
// element, data-shipsite-cta click -> cta_click. The first install on a page wins.)
export const eventAliases = {
  paywall_shown: "paywall_shown",
  cta_click: "cta_click",
};

export function installShipsiteFunnel(track, mayReport) {
  const seen = new WeakSet();
  const report = (name, el) => {
    if (!el || seen.has(el) || (mayReport && !mayReport())) return;
    seen.add(el);
    const props = {};
    for (const attr of ["data-product", "data-shipsite-offer", "data-shipsite-moment", "data-variant"]) {
      const value = el.getAttribute(attr);
      if (value) props[attr.replace(/^data-(shipsite-)?/, "")] = value;
    }
    track(name, props);
  };
  const scan = () => document.querySelectorAll("[data-shipsite-paywall]").forEach((el) => report("paywall_shown", el));
  if (document.readyState === "complete") scan();
  else {
    document.addEventListener("DOMContentLoaded", scan, { once: true });
    window.addEventListener("load", scan, { once: true });
  }
  new MutationObserver(() => scan()).observe(document.documentElement, { subtree: true, childList: true });
  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-shipsite-cta]") : null;
    if (!target) return;
    report("cta_click", target);
  }, true);
}
