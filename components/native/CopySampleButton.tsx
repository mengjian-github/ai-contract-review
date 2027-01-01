"use client";

import { useState } from "react";

/** Copies the worked example's full contract text so a visitor can paste it
 * into the reader (or any other tool) and check the page's table themselves. */
export default function CopySampleButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  }
  return (
    <span className="acr-copy-sample">
      <button type="button" className="ss-secondary" onClick={copy}>
        Copy full sample text
      </button>
      <span role="status" aria-live="polite" className="acr-copy-sample__status">
        {state === "copied"
          ? "Copied — paste it into the reader or any editor."
          : state === "failed"
            ? "Copy failed — select the text below and copy it manually."
            : ""}
      </span>
    </span>
  );
}
