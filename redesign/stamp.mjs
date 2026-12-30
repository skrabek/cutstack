/* Run after changing anything in site/:  node redesign/stamp.mjs
   Writes the list of files and a version into sw.js, so visitors get the new version and it all works offline.
   This is not a build step. The site runs without it; only offline use and updates depend on it.
   node redesign/stamp.mjs --check  only says whether sw.js is up to date.
   node redesign/stamp.mjs --built <folder> [extra files]  stamps a copy that another site has built. Files get the
   ?v=<hash> addresses its pages use, so no cache in between can hand over an old one. Extra files sit outside the folder. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [folder, ...extra] = process.argv[2] === "--built" ? process.argv.slice(3) : [];
const site = folder ? `${resolve(folder)}/` : fileURLToPath(new URL("site/", import.meta.url));
const files = readdirSync(site, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name !== "sw.js" && entry.name !== "LICENSE" && entry.name !== "share.png" && !entry.name.startsWith("."))
  .map((entry) => `${entry.parentPath}/${entry.name}`.replaceAll("\\", "/").slice(site.replaceAll("\\", "/").length).replace(/^\//, ""))
  .sort()
  .concat(extra);
const address = (file) => (folder && /\.(css|js|png|svg|woff2)$/.test(file) ? `${file}?v=${createHash("sha256").update(readFileSync(site + file)).digest("hex").slice(0, 8)}` : file);
const hash = createHash("sha256");
for (const file of files) hash.update(file).update(readFileSync(site + file));
const now = readFileSync(`${site}sw.js`, "utf8");
const list = files.map((file) => (file === "index.html" ? "./" : address(file)));
const next = now
  .replace(/const VERSION = ".*";/, `const VERSION = "${hash.digest("hex").slice(0, 12)}";`)
  .replace(/const FILES = \[[^\]]*\];/, `const FILES = [\n${list.map((file) => `  ${JSON.stringify(file)},`).join("\n")}\n];`);
if (process.argv.includes("--check")) {
  console.log(next === now ? "sw.js is up to date" : "sw.js is out of date: run node redesign/stamp.mjs");
  process.exitCode = next === now ? 0 : 1;
} else {
  writeFileSync(`${site}sw.js`, next);
  console.log(`${files.length} files, ${next.match(/VERSION = "(.*)"/)[1]}`);
}
