// props.site_version_id for rows the server itself writes: only ever the
// server's own validated `ver_…` stamp, never a browser's claim (the kit's
// site_version_id is overwritten on browser events; server-only events take
// it from the environment and carry none when the environment has none).
const EVENT_VERSION_RE = /^ver_[a-zA-Z0-9_.-]{1,124}$/;

export function serverEventVersion(env) {
  const raw = typeof env?.SHIPSITE_EVENT_VERSION === "string" ? env.SHIPSITE_EVENT_VERSION.trim() : "";
  return EVENT_VERSION_RE.test(raw) ? raw : null;
}
