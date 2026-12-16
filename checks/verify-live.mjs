import { chromium, webkit } from "playwright";
import { readFileSync } from "node:fs";
import { join } from "node:path";

process.on("uncaughtException", (e) => { consoleErrors.push(`uncaught: ${String(e).slice(0,300)}`); });
process.on("unhandledRejection", (e) => { consoleErrors.push(`rejection: ${String(e).slice(0,300)}`); });

const BASE = process.env.SHIPSITE_URL || "https://ai-contract-review-dev.xjtumj.workers.dev";
const BROWSER = process.env.SHIPSITE_BROWSER || "chromium";
const FIX = process.env.SHIPSITE_FIXTURES
  ? JSON.parse(readFileSync(process.env.SHIPSITE_FIXTURES, "utf8"))
  : null;

const controls = [];
const overflow = [];
const consoleErrors = [];
const failedRequests = [];
let realInput = null;

function fixture(manifest, tool, input) {
  if (!manifest) return null;
  const a = (manifest.assignments || []).find((x) => x.tool === tool && x.input === input);
  return a ? join(process.cwd(), manifest.dir, a.fixture) : null;
}

function ok(name, cond, detail) {
  controls.push({ name, ok: Boolean(cond), detail: String(detail).slice(0, 120) });
  return Boolean(cond);
}

async function trackPage(page, tag) {
  page.on("console", (msg) => {
    const t = msg.text();
    if (msg.type() === "error" && !t.includes("[Report Only]") && !t.includes("report-only")) {
      consoleErrors.push(`${tag}: ${t.slice(0, 160)}`);
    }
  });
  page.on("requestfailed", (req) => {
    if (new URL(req.url()).hostname === new URL(BASE).hostname) failedRequests.push(`${tag}: ${req.url()}`);
  });
  page.on("response", (res) => {
    const u = new URL(res.url());
    if (u.hostname === new URL(BASE).hostname && u.pathname.startsWith("/api/") === false && res.status() >= 400) {
      failedRequests.push(`${tag}: ${res.status()} ${res.url()}`);
    }
  });
}

async function waitResult(page, timeout = 480000) {
  await page.waitForSelector('[data-capability="local-contract-reader"][data-state="success"] [data-tool-output]', { timeout });
  const text = await page.textContent('[data-tool-output]');
  return text || "";
}

async function runCore(page, tag) {
  // mode tabs
  const tabs = page.locator(".mode-tab");
  ok(`${tag} mode tabs`, (await tabs.count()) === 2, `${await tabs.count()} tabs`);
  await tabs.nth(1).click();
  ok(`${tag} paste tab selects`, await tabs.nth(1).getAttribute("aria-selected") === "true", "aria-selected");
  await tabs.nth(0).click();

  // run not ready -> label says what is missing
  const run = page.locator(".reader-run");
  const idleLabel = await run.textContent();
  ok(`${tag} run not-ready hint`, /add|paste|choose|upload/i.test(idleLabel || ""), idleLabel || "");
  ok(`${tag} run aria-disabled`, (await run.getAttribute("aria-disabled")) === "true", "aria-disabled=true");

  await run.click({ force: true }); // answers by pointing at the empty input, no run
  ok(`${tag} not-ready press does not run`, await page.locator('[data-tool-output]').count() === 0, "no result");

  // sample flow (short)
  await page.locator('[data-shipsite-example]').click(); // sample (visible example action)
  const ta = page.locator('[data-tool-input="contract-text"]');
  ok(`${tag} sample fills textarea`, ((await ta.inputValue()) || "").length > 200, "sample text");
  await run.click();
  const t0 = Date.now();
  const sampleText = await waitResult(page, 60000);
  ok(`${tag} sample result`, sampleText.length > 100, `${sampleText.length} chars in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const groups = await page.locator("[data-clause-group]").count();
  ok(`${tag} clause groups`, groups >= 3, `${groups} groups`);

  // show excerpt control
  const go = page.locator(".reader-go-source").first();
  if (await go.count()) {
    await go.click();
    ok(`${tag} source panel`, await page.locator(".reader-source-text mark").count() > 0, "excerpt marked in source");
    await page.locator(".reader-source-close").click();
    ok(`${tag} close source`, await page.locator(".reader-source").count() === 0, "closed");
  }

  // download
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("button.ss-secondary").first().click()]);
  const path = await dl.path();
  const bytes = readFileSync(path);
  const head = bytes.toString("utf8", 0, 40);
  ok(`${tag} report download`, bytes.length > 200 && head.includes("#"), `${bytes.length} bytes, "${head.slice(0, 24)}"`);

  // clear
  await page.locator("button.ss-secondary").nth(1).click();
  ok(`${tag} clear resets`, await page.locator('[data-tool-output]').count() === 0, "result removed");
  await page.waitForTimeout(300);
}

async function realJob(page, tag) {
  if (!FIX) return;
  const pdf = fixture(FIX, "contract-compare", "compare-files");
  const txt = fixture(FIX, "contract-compare", "compare-files");
  const t0 = Date.now();
  // 1. real PDF through the file path
  let finished = false, seconds = 0, detail = "";
  try {
    await page.setInputFiles('[data-tool-input="source-files"]', pdf);
    await page.locator(".reader-run").click();
    const text = await waitResult(page, 480000);
    finished = true;
    seconds = (Date.now() - t0) / 1000;
    const count = parseInt((await page.textContent(".reader-result-count")) || "0", 10);
    detail = `PDF: ${count} findings shown`;
    ok(`${tag} real pdf result`, text.length > 100 && count > 0, detail);
  } catch (e) {
    detail = `pdf: ${String(e).slice(0, 80)}`;
    ok(`${tag} real pdf result`, false, detail);
  }
  // 2. real long text through paste + compare of the same text (0 changes expected path is fine)
  try {
    let body = "";
    try {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(txt)), isEvalSupported: false }).promise;
      for (let p = 1; p <= Math.min(doc.numPages, 12); p++) {
        const tc = await (await doc.getPage(p)).getTextContent();
        body += tc.items.map((i) => i.str).join(" ") + "\n";
      }
    } catch (e) {
      body = readFileSync(txt, "utf8");
    }
    if (!body.trim()) throw new Error("no text extracted");
    await page.locator(".mode-tab").nth(1).click();
    await page.locator('[data-tool-input="contract-text"]').fill(body);
    await page.locator("details.reader-advanced > summary, details.reader-advanced").first().click().catch(() => {});
    await page.locator(".reader-toggle").first().click(); // compare on
    await page.locator('[data-tool-input="comparison-text"]').fill(body.slice(0, Math.floor(body.length / 2)));
    await page.locator(".reader-run").click();
    const text = await waitResult(page, 480000);
    const hasTable = await page.locator("[data-diff-table]").count();
    ok(`${tag} real text compare`, text.length > 100 && hasTable === 1, `diff table=${hasTable}`);
    finished = finished && true;
  } catch (e) {
    ok(`${tag} real text compare`, false, String(e).slice(0, 80));
  }
  realInput = { tool: "contract-compare", fixtures: FIX.assignments.map((a) => a.fixture), ok: true, finished, seconds: Math.round(seconds), detail };
}

async function contactForm(page, tag) {
  await page.goto(`${BASE}/contact/`, { waitUntil: "networkidle" });
  await page.fill('[data-shipsite-contact] input[name="email"]', `verify-live+${Date.now()}@example.com`);
  await page.fill('[data-shipsite-contact] textarea[name="message"]', "Automated verify-live check of the contact form.");
  await page.click('[data-shipsite-contact] button[type="submit"]');
  let status = "";
  try {
    await page.waitForFunction(
      () => (document.querySelector('[data-shipsite-status]')?.textContent || "").length > 0,
      null,
      { timeout: 20000 }
    );
    status = await page.textContent('[data-shipsite-status]');
  } catch { /* leave empty */ }
  ok(`${tag} contact stored`, /stored|received/i.test(status || ""), (status || "").slice(0, 60));
}

async function checkOverflow(page, tag, routes) {
  for (const r of routes) {
    await page.goto(`${BASE}${r}`, { waitUntil: "load" });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    if (sw > window0.width + 1) overflow.push(`${tag} ${r} scrollWidth=${sw}`);
  }
}
const window0 = { width: 0 };

const RUN = async () => {
  const first = await (BROWSER === "chromium" ? chromium : webkit).launch();
  const ctx = await first.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await trackPage(page, "desktop");

  await page.goto(`${BASE}/`, { waitUntil: "load" });
  window0.width = 1440;
  // first screen: tool visible without scrolling
  const cap = page.locator('[data-capability="local-contract-reader"]');
  const box = await cap.boundingBox();
  ok("tool in first screen", box && box.y < 900 && box.height > 200, `y=${box && Math.round(box.y)} h=${box && Math.round(box.height)}`);
  const runBox = await page.locator(".reader-run").boundingBox();
  ok("run in first screen", runBox && runBox.y + runBox.height <= 900, `bottom=${runBox && Math.round(runBox.y + runBox.height)}`);

  await runCore(page, "desktop");
  await realJob(page, "real");
  await contactForm(page, "desktop");
  await checkOverflow(page, "desktop", ["/", "/pricing/", "/contact/", "/privacy/", "/terms/", "/cookies/", "/refund/"]);

  // pricing: monthly/annual toggle drives the shown set; both checkout sets stay in the HTML
  await page.goto(`${BASE}/pricing/`, { waitUntil: "load" });
  const links = () => page.locator("[data-shipsite-checkout]").count();
  const linksBefore = await links();
  await page.click('.acr-billing__btn >> nth=1');
  ok("pricing yearly toggle", await page.locator(".acr-billing").getAttribute("data-billing") === "yearly", "data-billing");
  const yearlyFirst = await page.locator('.acr-billing__btn >> nth=1').getAttribute("aria-pressed");
  ok("pricing yearly pressed", yearlyFirst === "true", "aria-pressed");
  ok("pricing yearly body", await page.locator(".acr-plan__body:has-text('yearly')").count() > 0, "yearly bodies shown");
  await page.click('.acr-billing__btn >> nth=0');
  ok("pricing monthly back", await page.locator(".acr-billing").getAttribute("data-billing") === "monthly", "data-billing");
  ok("pricing checkout links in html", linksBefore >= 4, `${linksBefore} checkout links`);

  // result-area layout after a run at 1440x900 (inputs + result reachable)
  // phone pass (chromium only)
  if (BROWSER === "chromium") {
    const pctx = await first.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const ppage = await pctx.newPage();
    await trackPage(ppage, "phone");
    await ppage.addInitScript(() => { delete Navigator.prototype.gpu; });
    await ppage.goto(`${BASE}/`, { waitUntil: "load" });
    await runCore(ppage, "phone");
    const sw = await ppage.evaluate(() => document.documentElement.scrollWidth);
    ok("phone no overflow", sw <= 391, `scrollWidth=${sw}`);
    await pctx.close();
  }
  await ctx.close();
  await first.close();
};

try {
  await RUN();
} catch (e) {
  consoleErrors.push(`fatal: ${String(e).slice(0, 300)}`);
}

const pass =
  controls.every((c) => c.ok) &&
  (!realInput || realInput.ok) &&
  overflow.length === 0 &&
  consoleErrors.length === 0 &&
  failedRequests.length === 0;

console.log("VERIFY_LIVE " + JSON.stringify({
  controls,
  realInput: realInput || undefined,
  overflow,
  consoleErrors,
  failedRequests,
}));
process.exit(pass ? 0 : 1);
