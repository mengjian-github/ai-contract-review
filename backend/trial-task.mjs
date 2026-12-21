// Server-only settlement of a logical trial task: at a job's final state the
// Worker writes exactly one `trial_task` row per logical job into
// shipsite_events, with a deterministic id so a replay of the same job can
// never add a second row.
//
// The row answers, from the server's own evidence only:
//   access       "free" | "paid"  — the entitlement actually reserved for this
//                job (a paid pack counts as paid). Anything else: null.
//   outcome      "ok" only when the delivery was usable, "error" when it was
//                not, null when the server has no delivery verdict.
//   cost_micros  the job's actual total cost in USD millionths, retries
//                included, as the cost ledger reports it. null when unknown.
//   allowance    the free limit per 30 days on the reserved entitlement.
//   hit          1 the first time an account reaches that free limit, 0
//                otherwise; null when the account, the limit or the account's
//                use in the window is unknown.
//   covered_from ISO date from which measurement is continuous and complete
//                under this policy; null until the caller can prove it.
//
// Nothing is inferred from the lane, the page's claims, the price or the
// visitor's current plan, and an unknown is null, never a guessed value.
// Owner runs, samples, probes and tests write nothing, an opt-out writes
// nothing, and a browser can never write this event: POST /api/_site/events
// refuses the name (backend/api.mjs). Device-lane work reports through the
// kit's own completion events and is not settled here.
//
// No site job path settles a server job today (the free reader runs on the
// visitor's device and AI deep reviews answer auth_required until sign-in and
// payments connect), so no row is written until a server job calls this.
import { serverEventVersion } from "./event-version.mjs";

export const TRIAL_TASK_EVENT = "trial_task";
/** The one project this settlement writes for. */
export const TRIAL_TASK_PROJECT_ID = "prj_55e7882c-3f3";
const JOB_ID_MAX = 200;

const encoder = new TextEncoder();

async function sha256Hex(text) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
  let hex = "";
  for (const byte of digest) hex += byte.toString(16).padStart(2, "0");
  return hex;
}

/** `evs_` + the first 16 lowercase hex of SHA-256 of UTF-8 JSON ["trial_task", projectId, stableJobId]. */
export async function trialTaskEventId(projectId, stableJobId) {
  return `evs_${(await sha256Hex(JSON.stringify([TRIAL_TASK_EVENT, projectId, stableJobId]))).slice(0, 16)}`;
}

function isoOrNull(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)) return null;
  return Number.isNaN(Date.parse(value)) ? null : value;
}

function countOrNull(value) {
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Settle one logical job. `job` is the server's own record of it:
 *   stableJobId         string — the same value for every retry of the job
 *   final               true — the job has reached its final state
 *   accountId           string | null — the account the entitlement was
 *                       reserved for (only its SHA-256 digest is stored, for
 *                       the once-per-account `hit`)
 *   reservedEntitlement { access: "free" | "paid", freeAllowancePer30Days,
 *                       freeUsedInWindow } | null — what was reserved for
 *                       this job; freeUsedInWindow is the account's free use
 *                       in the current 30-day window with this job counted
 *   delivery            { usable: boolean } | null — the server's verdict
 *   costMicros          integer — actual total USD millionths, retries included
 *   coveredFrom         ISO string | null — since when measurement is complete
 *   owner | sample | probe | test   true — excluded from measurement
 *   optOut              true — the account opted out of measurement
 * Resolves { written, id, reason }; `written` is false with reason "replay"
 * when this job was already settled.
 */
export async function settleTrialTask(env, job) {
  const projectId = typeof env?.SHIPSITE_PROJECT_ID === "string" ? env.SHIPSITE_PROJECT_ID.trim() : "";
  if (projectId !== TRIAL_TASK_PROJECT_ID) return { written: false, reason: "project_mismatch" };
  if (!env?.DB) return { written: false, reason: "storage_not_connected" };
  const stableJobId = typeof job?.stableJobId === "string" ? job.stableJobId.trim() : "";
  if (!stableJobId || stableJobId.length > JOB_ID_MAX) return { written: false, reason: "bad_job_id" };
  if (job?.owner === true || job?.sample === true || job?.probe === true || job?.test === true) return { written: false, reason: "excluded" };
  if (job?.optOut === true) return { written: false, reason: "opted_out" };
  if (job?.final !== true) return { written: false, reason: "not_final" };

  const reserved = isPlainObject(job.reservedEntitlement) ? job.reservedEntitlement : null;
  const access = reserved?.access === "free" || reserved?.access === "paid" ? reserved.access : null;
  const allowance = countOrNull(reserved?.freeAllowancePer30Days);
  const delivery = isPlainObject(job.delivery) ? job.delivery : null;
  const outcome = delivery?.usable === true ? "ok" : delivery?.usable === false ? "error" : null;
  const costMicros = countOrNull(job.costMicros);
  const coveredFrom = isoOrNull(job.coveredFrom);
  const now = new Date().toISOString();

  // hit: 1 the first time an account reaches its free limit, 0 otherwise. An
  // account whose id, limit or windowed use is unknown has no determinable
  // hit, and a missing account can never be assumed to be a new one.
  let hit = null;
  let firstReach = false;
  const accountId = typeof job.accountId === "string" ? job.accountId.trim() : "";
  const usedInWindow = countOrNull(reserved?.freeUsedInWindow);
  if (accountId && allowance !== null && allowance > 0 && usedInWindow !== null) {
    hit = 0;
    if (usedInWindow >= allowance) {
      const accountDigest = await sha256Hex(accountId);
      const reached = await env.DB
        .prepare("INSERT OR IGNORE INTO shipsite_trial_task_hits (project_id, account_digest, reached_at) VALUES (?1, ?2, ?3)")
        .bind(projectId, accountDigest, now)
        .run();
      if (Number(reached?.meta?.changes ?? 0) > 0) {
        hit = 1;
        firstReach = true;
      }
    }
  }

  const props = { access, outcome, cost_micros: costMicros, allowance, hit, covered_from: coveredFrom };
  const version = serverEventVersion(env);
  if (version) props.site_version_id = version;
  const id = await trialTaskEventId(projectId, stableJobId);
  try {
    const stored = await env.DB
      .prepare("INSERT OR IGNORE INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?1, ?2, NULL, ?3, ?4, NULL)")
      .bind(id, TRIAL_TASK_EVENT, JSON.stringify(props), now)
      .run();
    if (Number(stored?.meta?.changes ?? 0) === 0) return { written: false, id, reason: "replay" };
  } catch (error) {
    // The event is the record; a reach the failed insert could not pair with a
    // row is released so the next reaching job reports it once.
    if (firstReach) {
      await env.DB.prepare("DELETE FROM shipsite_trial_task_hits WHERE project_id = ?1 AND account_digest = ?2")
        .bind(projectId, await sha256Hex(accountId)).run().catch(() => undefined);
    }
    throw error;
  }
  return { written: true, id, reason: "settled" };
}
