-- Once-per-account state for the server-only trial_task settlement
-- (backend/trial-task.mjs): the first time an account reaches its free limit
-- per 30 days is recorded here, so `hit` is 1 exactly once for that account
-- and 0 afterwards. Only the SHA-256 digest of the account id is stored, never
-- the id itself, and nothing about the job or the visitor.
CREATE TABLE IF NOT EXISTS shipsite_trial_task_hits (
  project_id TEXT NOT NULL,
  account_digest TEXT NOT NULL,
  reached_at TEXT NOT NULL,
  PRIMARY KEY (project_id, account_digest)
);
