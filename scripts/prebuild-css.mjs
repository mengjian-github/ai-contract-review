// prebuild step: keep the site's recipe (components/native/recipe-styles.ts)
// pointing at the emitted globals stylesheet, so every page the platform
// renders keeps the look its engineer wrote. The recipe's template literal
// holds exactly one @import url() to the cached globals file; this keeps that
// hash current without ever writing a top-level line into the .ts module (a
// past version inserted the @import after the first newline, outside the
// template literal, and every build died on "Expected ident").
// scripts/emit-static-assets.mjs writes both files and lists them by hash.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const emit = () => execFileSync(process.execPath, ["scripts/emit-static-assets.mjs"], { stdio: "inherit" });

emit();

const manifest = JSON.parse(readFileSync("lib/static-assets.json", "utf8"));
const globalsUrl = Object.values(manifest).find((url) => String(url).includes("/globals."));
if (!globalsUrl) throw new Error("globals.css not emitted");

const path = "components/native/recipe-styles.ts";
const src = readFileSync(path, "utf8");
const open = src.indexOf("`");
const close = src.lastIndexOf("`");
if (open === -1 || close <= open) throw new Error("recipe template literal not found");
const wanted = `@import url("${globalsUrl}");`;
const inner = src.slice(open + 1, close);
if (inner !== wanted) {
  writeFileSync(path, src.slice(0, open + 1) + wanted + src.slice(close));
  console.log(`prebuild-css: recipe points at ${globalsUrl}`);
  emit(); // re-emit so the manifest matches the recipe's new text
} else {
  console.log("prebuild-css: recipe already points at globals.css");
}
