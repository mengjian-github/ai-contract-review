"use client";

// One visible "Restore purchase" action for guest buyers (pricing page):
// posts same-origin to /api/pay/restore, which matches the signed-in
// account's verified email to the buyer email the provider recorded on the
// order — never from a return URL. Points to sign-in when there is none.
import { useState } from "react";

export default function RestorePurchase() {
  const [state, setState] = useState<"idle" | "busy" | "done" | "signin" | "none" | "error">("idle");

  async function restore() {
    setState("busy");
    try {
      const res = await fetch("/api/pay/restore", { method: "POST", headers: { "Content-Type": "application/json" } });
      if (res.status === 401) { setState("signin"); return; }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) setState("done");
      else if (res.status === 404) setState("none");
      else setState("error");
    } catch {
      setState("error");
    }
  }

  return (
    <p className="acr-smallprint">
      <button type="button" data-shipsite-restore-purchase="true" onClick={restore} disabled={state === "busy"} style={{ background: "none", border: "none", padding: 0, font: "inherit", color: "inherit", textDecoration: "underline", cursor: "pointer" }}>
        {state === "busy" ? "Restoring…" : "Restore a purchase"}
      </button>
      {state === "signin" ? (
        <> — sign in with the Google account you paid with first, then restore.</>
      ) : state === "done" ? (
        <> — your plan is active on this account again.</>
      ) : state === "none" ? (
        <> — no purchase matched this account.</>
      ) : state === "error" ? (
        <> — something went wrong. Try again later.</>
      ) : null}
    </p>
  );
}
