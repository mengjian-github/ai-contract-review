"use client";

import { useState } from "react";

const STATUS =
  "Thank you — your message is stored and we will reply to the address you gave.";

export default function ContactForm() {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setStatus("");
    try {
      const res = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: String(data.get("email") ?? ""),
          message: String(data.get("message") ?? ""),
        }),
      });
      if (res.ok) {
        setStatus(STATUS);
        form.reset();
      } else {
        setStatus("Something went wrong storing your message. Please try again.");
      }
    } catch {
      setStatus("Something went wrong storing your message. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="acr-form" data-shipsite-contact onSubmit={onSubmit}>
      <label className="acr-form__label" htmlFor="contact-email">
        Your email (for the reply)
      </label>
      <input
        className="acr-form__input"
        id="contact-email"
        type="email"
        name="email"
        required
        autoComplete="email"
      />
      <label className="acr-form__label" htmlFor="contact-message">
        Your message
      </label>
      <textarea
        className="acr-form__input acr-form__input--area"
        id="contact-message"
        name="message"
        rows={7}
        required
      />
      <button className="acr-btn" type="submit" disabled={busy} aria-busy={busy}>
        {busy ? "Sending…" : "Send message"}
      </button>
      <p className="acr-form__status" data-shipsite-status role="status" aria-live="polite">
        {status}
      </p>
    </form>
  );
}
