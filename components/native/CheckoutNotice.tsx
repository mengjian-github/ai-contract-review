"use client";

// /pricing/?checkout=unavailable (and return states) — checkout answers browser
// navigations that reach it before it is ready with a redirect here. A short,
// plain note with links back to the plans and home, never raw JSON.
import { useEffect, useState } from "react";

const NOTES: Record<string, string> = {
  unavailable:
    "Checkout isn't available right now. Your plan purchase couldn't be started — please try again shortly.",
  cancelled:
    "You cancelled checkout — nothing was charged. You can pick a plan whenever you're ready.",
  returned:
    "Thanks — we're confirming your purchase. Your plan appears here once checkout completes.",
};

export default function CheckoutNotice() {
  const [state, setState] = useState<string | null>(null);
  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get("checkout");
    setState(value && NOTES[value] ? value : null);
  }, []);
  if (!state) return null;
  return (
    <section className="acr-row acr-row--tight" role="status" data-checkout-notice={state}>
      <div className="acr-shell acr-inner">
        <p className="acr-lede">{NOTES[state]}</p>
        <p>
          <a href="/pricing/#plans">Back to plans</a> · <a href="/">Go to the free reader</a>
        </p>
      </div>
    </section>
  );
}
